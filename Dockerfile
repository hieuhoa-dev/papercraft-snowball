FROM rust:1-slim-bookworm AS build
RUN rustup target add wasm32-unknown-unknown
WORKDIR /src
COPY . .
RUN ./scripts/build-web.sh && cargo build --release --locked -p snowball-server

FROM debian:bookworm-slim
COPY --from=build /src/target/release/snowball-server /usr/local/bin/
COPY --from=build /src/web /web
ENV WEB_DIR=/web PORT=8080
EXPOSE 8080
USER nobody
CMD ["snowball-server"]
