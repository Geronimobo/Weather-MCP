# MCP Weather Real Web

Proyecto de ejemplo para una **demo real de MCP** con interfaz web.

## Qué hace

- Levanta un **servidor MCP real** en `http://127.0.0.1:3000/mcp`
- Expone una tool MCP llamada **`get_weather`**
- Usa **Open-Meteo** para geocodificación y pronóstico
- Sirve una **interfaz web** en `http://127.0.0.1:3000`
- La web **no llama la API del clima directamente**: el host web crea un **cliente MCP** y usa ese cliente para consultar al servidor MCP

## Requisitos

- Node.js 20 o superior

## Instalación

```bash
npm install
```

## Ejecutar

```bash
npm start
```

Luego abre en el navegador:

```text
http://127.0.0.1:3000
```

## Qué mostrar en el video

1. Explica que la aplicación web es la interfaz que usa el usuario.
2. Muestra que existe un endpoint MCP real en `/mcp`.
3. Explica que el host web crea un cliente MCP.
4. Muestra la tool `get_weather` cargando las capacidades MCP.
5. Haz una consulta de clima y enseña el resultado.
6. Explica el flujo:

```text
Interfaz web -> Host web -> Cliente MCP -> Servidor MCP -> Tool get_weather -> Open-Meteo
```

## Probar el endpoint MCP con Inspector (opcional)

En otra terminal:

```bash
npx @modelcontextprotocol/inspector
```

Dentro del Inspector, conéctate a:

```text
http://127.0.0.1:3000/mcp
```

## Archivos principales

- `server.js`: backend Express, endpoint MCP, cliente MCP interno y lógica de clima
- `public/index.html`: interfaz web
- `public/app.js`: lógica de frontend
- `public/styles.css`: estilos
