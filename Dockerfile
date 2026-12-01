# syntax=docker/dockerfile:1
# OpenPacketLab: the web app and the optional sync server in one small static binary.
# Platforms: linux/amd64, linux/arm64, linux/arm/v7, linux/arm/v6, linux/386, linux/ppc64le,
# linux/s390x. The final image has no shell or package manager: only the binary and the web files.

FROM --platform=$BUILDPLATFORM node:26-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Cross-compile on the build machine with cargo-zigbuild (fast, no emulation).
# Crates are fetched once here and shared by every platform's build (a shared cache mount races).
FROM --platform=$BUILDPLATFORM rust:1-slim-bookworm AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3-pip && rm -rf /var/lib/apt/lists/* \
 && pip3 install --break-system-packages --no-cache-dir ziglang==0.17.1 cargo-zigbuild==0.24.1
WORKDIR /src
COPY package.json ./
COPY server/Cargo.toml server/Cargo.lock server/
RUN mkdir -p server/src && echo "fn main() {}" > server/src/main.rs && cd server && cargo fetch --locked && rm -rf src

FROM deps AS cross
ARG TARGETARCH
ARG TARGETVARIANT
RUN case "$TARGETARCH$TARGETVARIANT" in \
      amd64) t=x86_64-unknown-linux-musl ;; \
      arm64) t=aarch64-unknown-linux-musl ;; \
      armv7) t=armv7-unknown-linux-musleabihf ;; \
      armv6) t=arm-unknown-linux-musleabihf ;; \
      386) t=i686-unknown-linux-musl ;; \
      ppc64le) t=powerpc64le-unknown-linux-musl ;; \
      *) t=none ;; \
    esac && echo "$t" > /target && { [ "$t" = none ] || rustup target add "$t"; }
COPY server/ server/
RUN --mount=type=cache,target=/src/server/target,id=opl-server-$TARGETARCH$TARGETVARIANT \
    t=$(cat /target) && mkdir -p /out && if [ "$t" != none ]; then \
      cd server && cargo zigbuild --release --locked --target "$t" \
      && cp "target/$t/release/openpacketlab-server" /out/; fi

# s390x has no prebuilt musl standard library, so it builds natively (under emulation in CI).
# Alpine edge, because the stable release's Rust is older than the dependencies need.
FROM alpine:edge AS native
RUN apk add --no-cache cargo musl-dev
WORKDIR /src
COPY package.json ./
COPY server/ server/
# An explicit --target keeps crt-static off the proc-macros, which must stay dynamic.
RUN t=$(rustc -vV | sed -n 's/^host: //p') && cd server \
 && RUSTFLAGS="-C target-feature=+crt-static" cargo build --release --locked --target "$t" \
 && mkdir -p /out && cp "target/$t/release/openpacketlab-server" /out/

FROM cross AS server-amd64
FROM cross AS server-arm64
FROM cross AS server-arm
FROM cross AS server-386
FROM cross AS server-ppc64le
FROM native AS server-s390x
FROM server-${TARGETARCH} AS server

# The data directory, owned by the unprivileged user the server runs as.
FROM --platform=$BUILDPLATFORM alpine:3.24 AS rootfs
RUN mkdir -p /rootfs/data /rootfs/etc /rootfs/tmp && chown 65532:65532 /rootfs/data && chmod 1777 /rootfs/tmp \
 && echo "nonroot:x:65532:65532:nonroot:/data:/sbin/nologin" > /rootfs/etc/passwd \
 && echo "nonroot:x:65532:" > /rootfs/etc/group

FROM scratch
LABEL org.opencontainers.image.title="OpenPacketLab" \
      org.opencontainers.image.description="Open-source network simulator and teaching lab. No account required." \
      org.opencontainers.image.source="https://github.com/Lin8x/OpenPacketLab" \
      org.opencontainers.image.licenses="Apache-2.0"
COPY --from=rootfs /rootfs/ /
COPY --from=server /out/openpacketlab-server /openpacketlab-server
COPY --from=web /app/dist /web
ENV OPL_DATA=/data OPL_WEB_DIR=/web OPL_PORT=8080
VOLUME /data
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["/openpacketlab-server", "healthcheck"]
ENTRYPOINT ["/openpacketlab-server"]
CMD ["serve"]
