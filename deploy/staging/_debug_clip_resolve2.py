import asyncio, os
from sqlalchemy import select
from api.database.connection import init_database, get_session_factory
from api.database.models import DownloadJobDB
from api.services.artifact_service import resolve_source_media_reference
from api.security.media_storage import get_tenant_storage_root

async def main():
    await init_database(os.environ["GID_API_DATABASE_URL"], validate_revision=False)
    sm = get_session_factory()
    async with sm() as session:
        jid = "0a78e9c1-780b-40e9-a2b5-1b052cf5b406"
        r = (await session.execute(select(DownloadJobDB).where(DownloadJobDB.id == jid))).scalar_one()
        print("title", repr(r.title))
        print("file_path", r.file_path)
        print("status", r.status)
        tid = str(r.tenant_id)
        root = get_tenant_storage_root(tid)
        print("files:")
        for p in (root / "downloads").glob("*.mp4"):
            print(repr(p.name))
        resolved = await resolve_source_media_reference(session, f"job:{jid}", tid, user=None)
        print("resolved_repr", repr(resolved))

asyncio.run(main())
