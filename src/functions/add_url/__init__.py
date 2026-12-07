"""``add_url`` package marker.

Per Hard Rule #13, this ``__init__.py`` carries only the module
docstring. The package holds ``url_fetcher.py``, the SSRF-guarded URL
download primitive the backend's admin URL ingestion
(:func:`backend.services.ingestion.ingest_url`) calls in-process.
"""
