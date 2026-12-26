import io
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from PIL import Image, ImageSequence, UnidentifiedImageError

from .config import settings
from .models import User
from .security import require_user

router = APIRouter(tags=['图片素材'])


@router.post('/uploads/', status_code=201)
async def upload(file: UploadFile, user: User = Depends(require_user)):
    data = await file.read(2_000_001)
    if len(data) > 2_000_000:
        raise HTTPException(413, '图片不能超过 2 MB')
    try:
        image = Image.open(io.BytesIO(data))
        if image.format not in ['PNG', 'JPEG', 'WEBP', 'GIF', 'ICO'] or image.width > 4096 or image.height > 4096:
            raise ValueError()
        animated = image.format == 'GIF' and getattr(image, 'n_frames', 1) > 1
        if getattr(image, 'n_frames', 1) > 120 or image.width * image.height * getattr(image, 'n_frames', 1) > 64_000_000:
            raise ValueError()
        frames = [frame.convert('RGBA').copy() for frame in ImageSequence.Iterator(image)] if animated else []
        durations = [frame.info.get('duration', 100) for frame in ImageSequence.Iterator(image)] if animated else []
        image.load()
        # Re-encode to remove metadata and prevent serving uploaded active content.
        image = image.convert('RGBA')
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, '请选择不超过 4096 × 4096 的 PNG、JPG、WebP、GIF 或 ICO 图片；动图最多 120 帧且总像素不超过 6400 万')
    directory = Path(settings().storage_dir) / 'uploads'
    directory.mkdir(parents=True, exist_ok=True)
    name = uuid4().hex + ('.gif' if animated else '.webp')
    if animated:
        frames[0].save(directory / name, format='GIF', save_all=True, append_images=frames[1:], duration=durations, loop=0, disposal=2)
    else:
        image.save(directory / name, format='WEBP', quality=90)
    return {'url': '/uploads/' + name}
