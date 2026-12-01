"""Download job persistence and lookup — sync between engine and database."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.database.models import DownloadJobDB
from src.models.download import DownloadJob, DownloadRequest
from src.models.enums import DownloadStatus


async def get_job_from_db(
    session: AsyncSession,
    job_id: str,
    tenant_id: str | None = None,
    user_id: str | None = None,
) -> DownloadJobDB | None:
    """Get a download job by id, strictly scoped by tenant and optional user."""
    query = select(DownloadJobDB).where(DownloadJobDB.id == job_id)
    if tenant_id is not None:
        query = query.where(DownloadJobDB.tenant_id == tenant_id)
    if user_id is not None:
        query = query.where(DownloadJobDB.user_id == user_id)
    result = await session.execute(query)
    return result.scalars().one_or_none()


async def update_job_status(
    session: AsyncSession,
    job_id: str,
    status: str,
    progress_percent: float | None = None,
    speed_bps: float | None = None,
    eta_seconds: int | None = None,
    bytes_downloaded: int | None = None,
    total_bytes: int | None = None,
    error_message: str | None = None,
    file_path: str | None = None,
    file_size_bytes: int | None = None,
    title: str | None = None,
) -> None:
    """Update a job's status and progress in the database."""
    result = await session.execute(select(DownloadJobDB).where(DownloadJobDB.id == job_id))
    row = result.scalars().one_or_none()
    if not row:
        return
    row.status = status
    if progress_percent is not None:
        row.progress_percent = progress_percent
    if speed_bps is not None:
        row.speed_bps = speed_bps
    if eta_seconds is not None:
        row.eta_seconds = eta_seconds
    if bytes_downloaded is not None:
        row.bytes_downloaded = bytes_downloaded
    if total_bytes is not None:
        row.total_bytes = total_bytes
    if error_message is not None:
        row.error_message = error_message
    if file_path is not None:
        row.file_path = file_path
    if file_size_bytes is not None:
        row.file_size_bytes = file_size_bytes
    if title is not None:
        row.title = title
    if status in ("completed", "failed", "cancelled"):
        row.completed_at = datetime.utcnow()
    session.add(row)


async def persist_job(
    session: AsyncSession,
    job: DownloadJob,
    user_id: str = "system",
    tenant_id: str = "default",
) -> DownloadJobDB:
    """Create a DownloadJobDB from an in-memory DownloadJob."""
    provider = "generic"
    if job.request and job.request.url:
        if "youtube" in job.request.url or "youtu.be" in job.request.url:
            provider = "youtube"
        elif "facebook" in job.request.url:
            provider = "facebook"

    media_type = "video"
    if job.request and hasattr(job.request, "media_type"):
        media_type = getattr(job.request.media_type, "value", str(job.request.media_type))

    quality = None
    if job.request and hasattr(job.request, "quality"):
        quality = getattr(job.request.quality, "value", str(job.request.quality))

    url = job.request.url if job.request else ""
    status = job.progress.status.value if job.progress else "created"

    file_path = None
    file_size_bytes = None
    title = None
    if job.result:
        file_path = getattr(job.result, "file_path", None)
        file_size_bytes = getattr(job.result, "file_size_bytes", None)
        title = getattr(job.result, "title", None)

    db_user_id = user_id
    metadata_json = {}
    if user_id and (user_id.startswith("service:") or user_id.startswith("api_key:")):
        db_user_id = None
        metadata_json = {"service_account": user_id}

    db_job = DownloadJobDB(
        id=job.job_id,
        url=url,
        provider=provider,
        media_type=media_type,
        status=status,
        priority=job.priority,
        title=title,
        quality=quality,
        file_path=file_path,
        file_size_bytes=file_size_bytes,
        progress_percent=job.progress.percent if job.progress else 0.0,
        speed_bps=job.progress.speed_bytes_per_second if job.progress else 0.0,
        eta_seconds=job.progress.eta_seconds if job.progress else None,
        bytes_downloaded=job.progress.bytes_downloaded if job.progress else 0,
        total_bytes=job.progress.total_bytes if job.progress else None,
        user_id=db_user_id,
        tenant_id=tenant_id,
        metadata_json=metadata_json,
    )
    session.add(db_job)
    return db_job


def job_to_response(job: DownloadJob) -> dict:
    """Map in-memory DownloadJob to API response dict."""
    progress = job.progress
    result = job.result
    req = job.request
    file_size_bytes = result.file_size_bytes if result else None
    file_size_human = result.file_size_human if result else None
    return {
        "job_id": job.job_id,
        "status": progress.status.value if progress else "created",
        "url": req.url if req else "",
        "progress_percent": progress.percent if progress else 0.0,
        "priority": job.priority,
        "speed_human": progress.speed_human if progress else None,
        "eta_human": progress.eta_human if progress else None,
        "title": job.title or (result.title if result else None),
        "media_type": (
            result.media_type.value if result
            else (req.media_type.value if req else None)
        ),
        "quality": (
            result.quality if result and result.quality
            else (req.quality.value if req else None)
        ),
        "error_message": result.error_message if result else None,
        "file_path": result.file_path if result else None,
        "file_size_bytes": file_size_bytes,
        "file_size_human": file_size_human,
        "duration": getattr(result, "duration_seconds", None) if result else None,
    }


def db_job_to_response(row: DownloadJobDB) -> dict:
    """Map persisted DownloadJobDB to the same shape as job_to_response.

    Used when the in-memory engine was reset (API restart) so completed
    downloads still appear in Media Library / clip pickers.
    """
    size = row.file_size_bytes
    human = None
    if isinstance(size, int) and size > 0:
        if size >= 1024**3:
            human = f"{size / (1024**3):.2f} GB"
        elif size >= 1024**2:
            human = f"{size / (1024**2):.1f} MB"
        elif size >= 1024:
            human = f"{size / 1024:.0f} KB"
        else:
            human = f"{size} B"
    return {
        "job_id": row.id,
        "id": row.id,
        "status": row.status or "created",
        "url": row.url or "",
        "progress_percent": float(row.progress_percent or 0.0),
        "priority": row.priority or "normal",
        "speed_human": None,
        "eta_human": None,
        "title": row.title,
        "media_type": row.media_type,
        "quality": row.quality,
        "error_message": row.error_message,
        "file_path": row.file_path,
        "file_size_bytes": size,
        "file_size_human": human,
        "duration": row.duration_seconds,
        "filename": Path(row.file_path).name if row.file_path else None,
    }
