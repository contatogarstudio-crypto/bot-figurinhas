FROM node:22-bookworm

RUN apt-get update && apt-get install -y ffmpeg git python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/yt-dlp \
    && /opt/yt-dlp/bin/pip install --no-cache-dir yt-dlp

ENV PATH="/opt/yt-dlp/bin:$PATH"
ENV AUTO_UPDATE=false

WORKDIR /app

COPY package*.json ./
RUN npm ci
RUN npm install --no-save --package-lock=false pg@8 @types/pg@8

COPY . .

CMD ["npm", "start"]
