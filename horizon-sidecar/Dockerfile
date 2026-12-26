ARG PYTHON_IMAGE=python:3.11-slim
FROM ${PYTHON_IMAGE}

ARG HORIZON_TARBALL=https://github.com/Thysrael/Horizon/archive/cbc3bd99d304c985ad219babbc4cde70d398dcff.tar.gz
ARG UV_DEFAULT_INDEX=https://pypi.org/simple

ENV PYTHONUNBUFFERED=1 \
    UV_DEFAULT_INDEX=${UV_DEFAULT_INDEX} \
    HORIZON_APP_ROOT=/app \
    HORIZON_DATA_DIR=/app/data

WORKDIR /app

RUN pip install --no-cache-dir -i ${UV_DEFAULT_INDEX} uv \
    && python3 -c "import io, tarfile, urllib.request; data = urllib.request.urlopen('${HORIZON_TARBALL}', timeout=60).read(); tf = tarfile.open(fileobj=io.BytesIO(data), mode='r:gz'); top = tf.getnames()[0].split('/')[0] + '/'; [tf.extract(m, '/app') for m in tf.getmembers() if m.name.startswith(top) and m.name != top and not setattr(m, 'name', m.name[len(top):])]" \
    && uv sync --frozen --no-dev

COPY bridge.py /app/bridge.py
COPY profiles/crypto /app/profiles/crypto

RUN mkdir -p /app/data/summaries

EXPOSE 8100

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8100/health', timeout=4)" || exit 1

CMD ["uv", "run", "--no-sync", "uvicorn", "bridge:app", "--host", "0.0.0.0", "--port", "8100"]
