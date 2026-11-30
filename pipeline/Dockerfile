# Built from source because upstream ships no image and its own Dockerfile is missing
# (felt/tippecanoe issues #369, #370).
FROM python:3.13-slim AS tippecanoe
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential git libsqlite3-dev zlib1g-dev ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch 2.79.0 https://github.com/felt/tippecanoe.git /src/tippecanoe \
 && make -C /src/tippecanoe -j"$(nproc)" \
 && make -C /src/tippecanoe install

FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      libsqlite3-0 zlib1g curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=tippecanoe /usr/local/bin/tippecanoe /usr/local/bin/
COPY --from=tippecanoe /usr/local/bin/tippecanoe-decode /usr/local/bin/
COPY --from=tippecanoe /usr/local/bin/tippecanoe-enumerate /usr/local/bin/
COPY --from=tippecanoe /usr/local/bin/tippecanoe-json-tool /usr/local/bin/
COPY --from=tippecanoe /usr/local/bin/tile-join /usr/local/bin/

ARG PMTILES_VERSION=1.31.2
RUN curl -sSLf "https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/go-pmtiles_${PMTILES_VERSION}_Linux_x86_64.tar.gz" \
      | tar -xz -C /usr/local/bin pmtiles \
 && chmod +x /usr/local/bin/pmtiles

RUN pip install --no-cache-dir \
      "h3==4.5.0" "pyarrow==25.0.1" "shapely==2.1.2" "numpy>=2.5,<3" "pyogrio==0.13.0" \
      "pytest==9.0.3" "ruff==0.16.3"

# The repo is bind-mounted at /work, so the package is imported from the mount rather than
# installed. Keeps edit-run cycles free of image rebuilds.
ENV PYTHONPATH=/work/pipeline PYTHONUNBUFFERED=1
WORKDIR /work
