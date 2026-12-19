"""GET /nkd-branches/preview?filename=&subfolder=&type=   an image from output, temp or input at a small size.

The panel shows many images at once and the originals can be very large. Nothing is written to disk.
"""
import asyncio
import os
from io import BytesIO

import folder_paths
from aiohttp import web
from PIL import Image, ImageOps
from server import PromptServer

SIDE = 512


def find(filename, subfolder, kind):
    """The file, or None if there is none or the path leaves its folder."""
    root = folder_paths.get_directory_by_type(kind)
    if not root or not filename:
        return None
    root = os.path.realpath(root)
    path = os.path.realpath(os.path.join(root, subfolder, filename))
    try:
        inside = os.path.commonpath((root, path)) == root
    except ValueError:   # another drive
        return None
    return path if inside and os.path.isfile(path) else None


def reduce(path):
    with Image.open(path) as img:
        img.draft("RGB", (SIDE, SIDE))
        img.thumbnail((SIDE, SIDE), reducing_gap=2.0)
        out = BytesIO()
        ImageOps.exif_transpose(img).convert("RGBA" if "A" in img.getbands() or "transparency" in img.info else "RGB").save(out, "WEBP", quality=80)
        return out.getvalue()


@PromptServer.instance.routes.get("/nkd-branches/preview")
async def preview(request):
    q = request.rel_url.query
    path = find(q.get("filename", ""), q.get("subfolder", ""), q.get("type", "output"))
    if not path:
        return web.Response(status=404)
    try:
        body = await asyncio.to_thread(reduce, path)
    except (OSError, ValueError, Image.DecompressionBombError):
        return web.Response(status=415)   # the page asks for the original instead
    return web.Response(body=body, content_type="image/webp", headers={"Cache-Control": "private, max-age=600"})
