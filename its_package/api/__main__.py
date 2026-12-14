"""Run the ITS Vision Suite REST API via `python -m its_package.api`."""

import os
import uvicorn


def main() -> None:
    host = os.getenv("ITS_API_HOST", "0.0.0.0")
    port = int(os.getenv("ITS_API_PORT", "8000"))
    uvicorn.run("its_package.api.app:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    main()
