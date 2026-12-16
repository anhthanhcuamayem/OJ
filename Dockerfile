FROM node:24-bullseye-slim

ENV NODE_ENV=production \
    HOST=127.0.0.1 \
    PORT=3000 \
    DATABASE_PATH=/app/data/oj.db \
    TESTCASE_DIR=/app/data/testcases \
    JUDGE_WORK_DIR=/tmp

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends g++ python3 coreutils bash \
    && rm -rf /var/lib/apt/lists/* \
    && node --version \
    && g++ --version \
    && python3 --version \
    && timeout --version \
    && node --version | grep -Eq '^v24\.' \
    && g++ --version | grep -Eq '\b10\.2\.1\b' \
    && python3 --version | grep -Eq '^Python 3\.9\.2$' \
    && timeout --version | grep -q 'GNU coreutils'

COPY package.json ./
RUN npm install --omit=dev

COPY --chown=node:node . .
RUN mkdir -p /app/data/testcases /tmp \
    && chown -R node:node /app

USER node
EXPOSE 3000
CMD ["node", "server.js"]
