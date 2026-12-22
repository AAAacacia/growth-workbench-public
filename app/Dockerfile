FROM node:24-bookworm-slim

WORKDIR /app
RUN install -d -o node -g node /var/lib/workbench
COPY --chown=node:node server.mjs ai-assistant.mjs habit-store.mjs journal-store.mjs goal-store.mjs budget-store.mjs template-store.mjs study-store.mjs block-store.mjs resource-store.mjs free-focus-store.mjs export-data.mjs review-workbook.mjs ./
COPY --chown=node:node public/ ./public/

USER node
EXPOSE 4317
CMD ["node", "server.mjs"]
