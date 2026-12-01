import asyncio, os
from sqlalchemy import select
from api.database.connection import init_database, get_session_factory
from api.database.models import DownloadJobDB
from api.security.media_storage import get_tenant_storage_root, resolve_and_authorize_clip_source
from api.services.artifact_service import resolve_source_media_reference

async def main():
    url = os.environ["GID_API_DATABASE_URL"]
    await init_database(url, validate_revision=False)
    sm = get_session_factory()
    async with sm() as session:
        rows = (await session.execute(select(DownloadJobDB).limit(10))).scalars().all()
        print("COUNT", len(rows))
        for r in rows:
            print("---")
            print("id", r.id)
            print("tenant", r.tenant_id)
            print("status", r.status)
            print("file_path", r.file_path)
            print("exists", bool(r.file_path and os.path.exists(r.file_path)))
            root = get_tenant_storage_root(str(r.tenant_id))
            print("tenant_root", root, "exists", root.exists())
            if root.exists():
                downloads = root / "downloads"
                print("downloads", downloads.exists())
                if downloads.exists():
                    print([p.name for p in list(downloads.glob("*.mp4"))[:5]])
        tid = "00000000-0000-0000-0000-000000000001"
        jid = "0a78e9c1-780b-40e9-a2b5-1b052cf5b406"
        try:
            resolved = await resolve_source_media_reference(session, f"job:{jid}", tid, user=None)
            print("RESOLVED", resolved)
            try:
                p = resolve_and_authorize_clip_source(source=resolved, tenant_id=tid, user_id="x", is_admin=True)
                print("AUTHORIZED_PATH", p)
            except Exception as e:
                print("AUTH_ERR", type(e).__name__, getattr(e, "detail", e))
        except Exception as e:
            print("RESOLVE_ERR", type(e).__name__, getattr(e, "detail", e))

asyncio.run(main())
