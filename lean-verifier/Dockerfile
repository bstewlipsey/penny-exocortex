FROM node:22-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates git \
  && rm -rf /var/lib/apt/lists/*

ENV ELAN_HOME=/usr/local/elan
ENV PATH="/usr/local/elan/bin:${PATH}"

RUN curl -sSf https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh \
  | sh -s -- -y --default-toolchain leanprover/lean4:stable \
  && chmod -R a+rX /usr/local/elan \
  && lean --version

WORKDIR /app
COPY server.js /app/server.js

USER node
EXPOSE 8080
CMD ["node", "server.js"]
