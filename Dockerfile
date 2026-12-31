ARG FRONTEND=source
FROM node:24-alpine AS ui-source
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src ./src
COPY database/*-contract.mjs /app/database/
COPY dist/private-edits.js /app/dist/
COPY frontend/checks/copy-pdf-cmaps.mjs ./checks/
RUN npm run build

# Offline builds may use the exact same Vite output as the desktop bundle.
FROM scratch AS ui-prebuilt
COPY frontend/build/ /app/frontend/build/
FROM ui-${FRONTEND} AS ui

FROM node:24-alpine
WORKDIR /app
COPY server.mjs integrations.mjs private-sync.mjs im-intake.mjs weixin.mjs wechat-reminders.mjs background-intake.mjs archive-search.mjs harness-gateway.mjs harness-token-files.mjs ./
COPY ai ./ai
COPY database ./database
COPY vendor/QRCode ./vendor/QRCode
COPY vendor/LICENSE-*.txt ./vendor/
COPY dist ./dist
COPY --from=ui /app/frontend/build/ ./frontend/build/
RUN install -d -o node -g node -m 0700 /var/lib/niuma \
    && install -o node -g node -m 0600 /dev/null /var/lib/niuma/.keep
USER node
CMD ["node", "server.mjs"]
