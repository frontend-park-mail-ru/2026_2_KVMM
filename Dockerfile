FROM node:24-alpine AS manifests

WORKDIR /app

COPY package*.json ./
COPY packages/chat-socket/package.json ./packages/chat-socket/
COPY packages/router/package.json ./packages/router/
COPY packages/utils/package.json ./packages/utils/

FROM manifests AS build

RUN --mount=type=cache,target=/root/.npm npm ci

COPY . .
RUN npm run build

FROM manifests AS runtime

ENV NODE_ENV=production
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

COPY --from=build /app/packages ./packages

COPY server ./server
COPY --from=build /app/dist ./dist

EXPOSE 8001

CMD ["node", "server"]
