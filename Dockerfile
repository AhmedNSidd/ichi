FROM node:24-alpine AS build
WORKDIR /app
COPY build.js package.json ./
COPY fonts ./fonts
COPY src ./src
RUN node build.js

FROM node:24-alpine
WORKDIR /app
COPY package.json server.js icon.png banner.jpg ./
COPY src ./src
COPY emotes ./emotes
COPY --from=build /app/dist ./dist
RUN mkdir /data && chown node /data
USER node
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "server.js"]
