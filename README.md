# Weather MCP

A working Model Context Protocol demo with a web interface. An MCP server exposes a get_weather tool, and the web app never calls the weather API directly: it goes through an MCP client.

## How it works

Web interface -> web host -> MCP client -> MCP server -> get_weather tool -> Open-Meteo

The MCP endpoint is served at http://127.0.0.1:3000/mcp and the web interface at http://127.0.0.1:3000

## Running it

```bash
npm install
npm start
```

Requires Node 20 or newer.

## Inspecting the endpoint

```bash
npx @modelcontextprotocol/inspector
```

Then connect to http://127.0.0.1:3000/mcp

## Files

- server.js: Express backend, MCP endpoint, internal MCP client and weather logic
- public/index.html: web interface
- public/app.js: frontend logic
- public/styles.css: styles
