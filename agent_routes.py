"""Channel for a local agent to read and change the workflow that is open in ComfyUI.

GET  /nkd-branches/canvas?workflow=Name.json   what is on the canvas right now, and `canvas`, a mark of that state
POST /nkd-branches/agent  {"workflow": "Name.json", "reason": "why", "canvas": "mark", "changes": [...]}
  changes: {"node": 12, "widget": "text", "value": "..."}  or  {"node": "5:12", "mode": "active|mute|bypass"}
           {"node": 12, "title": "..."}
           {"add": "LoadImage", "ref": "ref1", "widgets": {...}, "near": 12}  {"connect": {"from": "ref1", "output": "IMAGE", "to": 12, "input": "image"}}
           {"disconnect": {"to": 12, "input": "image"}}  {"remove": 12}
The open page applies all of them or none (Branches keeps a version of the change) and answers. With `canvas`, the
request is refused as "stale" if the canvas changed since it was read. This call returns the page's answer,
or {"status": "pending"} if the page is still waiting for the user. GET /nkd-branches/agent/<id> reads it later.
"""
import asyncio
import re
import uuid
from collections import OrderedDict

from aiohttp import web
from server import PromptServer

EVENT = "nkd_branches.agent"
MODES = {"active", "mute", "bypass"}
NODE_ID = re.compile(r"^\d+(:\d+)*$")
MAX_CHANGES, MAX_TEXT = 100, 200_000

answers = OrderedDict()   # request id -> the page's answer, newest last
waiting = {}              # request id -> future the POST is waiting on


REF = re.compile(r"^[A-Za-z][\w-]{0,40}$")


def scalar(v):
    return isinstance(v, (bool, int, float)) or (isinstance(v, str) and len(v) <= MAX_TEXT)


def is_node(v):
    return isinstance(v, (int, str)) and bool(NODE_ID.match(str(v)))


def is_ref_or_node(v):
    return is_node(v) or (isinstance(v, str) and bool(REF.match(v)))


def text(v, limit=200):
    return isinstance(v, str) and 0 < len(v) <= limit


def check_change(c):
    """Return a message if one change is not acceptable, else None."""
    if not isinstance(c, dict):
        return "Each change must be an object."
    kind = [k for k in ("add", "connect", "disconnect", "remove") if k in c]
    if len(kind) > 1:
        return "A change does only one thing."
    if kind == ["add"]:
        if set(c) - {"add", "ref", "title", "widgets", "near", "pos"} or not text(c["add"]):
            return "add is {add: node type, ref?, title?, widgets?, near?, pos?}."
        if "ref" in c and not (isinstance(c["ref"], str) and REF.match(c["ref"])):
            return "ref must be a short name such as ref1."
        if "title" in c and not text(c["title"]):
            return "title must be text."
        if "near" in c and not is_ref_or_node(c["near"]):
            return "near must be a node id or a ref."
        if "pos" in c and not (isinstance(c["pos"], list) and len(c["pos"]) == 2 and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in c["pos"])):
            return "pos must be [x, y]."
        widgets = c.get("widgets", {})
        if not isinstance(widgets, dict) or len(widgets) > 50 or not all(text(k) and scalar(v) for k, v in widgets.items()):
            return "widgets must map widget names to text, numbers or true/false."
        return None
    if kind == ["connect"]:
        x = c["connect"]
        if set(c) != {"connect"} or not isinstance(x, dict) or set(x) != {"from", "output", "to", "input"} or not (is_ref_or_node(x["from"]) and is_ref_or_node(x["to"]) and text(x["output"]) and text(x["input"])):
            return "connect is {connect: {from, output, to, input}}."
        return None
    if kind == ["disconnect"]:
        x = c["disconnect"]
        if set(c) != {"disconnect"} or not isinstance(x, dict) or set(x) != {"to", "input"} or not (is_ref_or_node(x["to"]) and text(x["input"])):
            return "disconnect is {disconnect: {to, input}}."
        return None
    if kind == ["remove"]:
        return None if set(c) == {"remove"} and is_ref_or_node(c["remove"]) else "remove is {remove: node id}."
    if not is_node(c.get("node")):
        return "Each change needs a node id such as 12 or \"5:12\"."
    if "mode" in c:
        return None if set(c) == {"node", "mode"} and c["mode"] in MODES else "A mode change is {node, mode} with mode active, mute or bypass."
    if "title" in c:
        return None if set(c) == {"node", "title"} and text(c["title"]) else "A title change is {node, title} with the title as text."
    if set(c) != {"node", "widget", "value"} or not text(c["widget"]) or not scalar(c["value"]):
        return "A value change is {node, widget, value} with a text, a number or true/false."
    return None


def check(body):
    """Return a message if the request is not acceptable, else None."""
    if not isinstance(body, dict) or set(body) - {"workflow", "reason", "canvas", "changes"}:
        return "Send {workflow, reason, canvas?, changes}."
    if not text(body.get("workflow"), 300):
        return "workflow must be the name of the workflow file."
    if not isinstance(body.get("reason", ""), str) or len(body.get("reason", "")) > 500:
        return "reason must be text of at most 500 characters."
    if "canvas" in body and not text(body["canvas"], 40):
        return "canvas must be the mark that GET /nkd-branches/canvas returned."
    changes = body.get("changes")
    if not isinstance(changes, list) or not 0 < len(changes) <= MAX_CHANGES:
        return f"changes must be a list of 1 to {MAX_CHANGES} items."
    for c in changes:
        problem = check_change(c)
        if problem:
            return problem
    return None


def remember(rid, answer):
    answers[rid] = answer
    while len(answers) > 50:
        answers.popitem(last=False)


async def ask_page(request, body):
    """Send a request to the open page and wait for its answer, up to ?wait= seconds."""
    if not PromptServer.instance.sockets:
        return web.json_response({"status": "no_page", "message": "ComfyUI is not open in a browser."})
    rid = uuid.uuid4().hex[:12]
    future = asyncio.get_running_loop().create_future()
    waiting[rid] = future
    while len(waiting) > 50:
        waiting.pop(next(iter(waiting)))
    PromptServer.instance.send_sync(EVENT, {"id": rid, **body})
    try:
        seconds = min(max(float(request.query.get("wait", 15)), 0), 120)
    except ValueError:
        seconds = 15
    try:
        answer = await asyncio.wait_for(asyncio.shield(future), timeout=seconds)
    except asyncio.TimeoutError:
        answer = {"status": "pending"}
    return web.json_response({"id": rid, **answer})


routes = PromptServer.instance.routes


@routes.get("/nkd-branches/canvas")
async def read_canvas(request):
    return await ask_page(request, {"read": True, "workflow": request.query.get("workflow", "")[:300]})


@routes.post("/nkd-branches/agent")
async def agent_request(request):
    try:
        body = await request.json()
    except ValueError:
        return web.json_response({"error": "The body must be JSON."}, status=400)
    problem = check(body)
    if problem:
        return web.json_response({"error": problem}, status=400)
    return await ask_page(request, body)


@routes.get("/nkd-branches/agent/{id}")
async def agent_answer(request):
    rid = request.match_info["id"]
    if rid in answers:
        return web.json_response({"id": rid, **answers[rid]})
    return web.json_response({"id": rid, "status": "pending" if rid in waiting else "unknown"})


@routes.post("/nkd-branches/agent/{id}/result")
async def agent_result(request):
    rid = request.match_info["id"]
    try:
        answer = await request.json()
    except ValueError:
        return web.json_response({"error": "The body must be JSON."}, status=400)
    if rid not in waiting or not isinstance(answer, dict):
        return web.json_response({"error": "Unknown request."}, status=404)
    if "nodes" not in answer:   # a canvas reading is for now, not for later
        remember(rid, answer)
    future = waiting.pop(rid)
    if not future.done():
        future.set_result(answer)
    return web.json_response({})
