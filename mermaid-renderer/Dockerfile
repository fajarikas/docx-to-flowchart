FROM node:20-alpine

RUN apk add --no-cache chromium
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

WORKDIR /app

COPY package.json .
RUN npm install
RUN npm install -g @mermaid-js/mermaid-cli

COPY server.js .

CMD ["node", "server.js"]