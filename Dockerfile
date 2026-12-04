FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production
ENV PORT=8741
ENV HOST=0.0.0.0
ENV TUTOR_DATA=/data/tutor.db
ENV TUTOR_TZ=Europe/Madrid
VOLUME /data
EXPOSE 8741
CMD ["node", "dist/server/index.js"]
