FROM node:24-alpine
LABEL org.opencontainers.image.title="Resolvia"
WORKDIR /app
ENV RESOLVIA_CONTAINER=1 NODE_ENV=production HOST_IP=0.0.0.0 PORT=3000 DATA_DIR=/app/data PUBLIC_ORIGIN=http://127.0.0.1:3000
RUN mkdir /app/data && chown node:node /app/data
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev && node -e "require('@currentspace/http3')"
COPY server.mjs gateway.mjs edge.mjs failover.mjs ./
COPY src/ src/
COPY public/ public/
USER node
EXPOSE 3000/tcp
CMD ["node", "server.mjs"]
