import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const MCP_PATH = '/mcp';

const WEATHER_CODE_MAP = {
  0: 'Despejado',
  1: 'Mayormente despejado',
  2: 'Parcialmente nublado',
  3: 'Nublado',
  45: 'Niebla',
  48: 'Niebla con escarcha',
  51: 'Llovizna ligera',
  53: 'Llovizna moderada',
  55: 'Llovizna intensa',
  56: 'Llovizna helada ligera',
  57: 'Llovizna helada intensa',
  61: 'Lluvia ligera',
  63: 'Lluvia moderada',
  65: 'Lluvia intensa',
  66: 'Lluvia helada ligera',
  67: 'Lluvia helada intensa',
  71: 'Nieve ligera',
  73: 'Nieve moderada',
  75: 'Nieve intensa',
  77: 'Granos de nieve',
  80: 'Chubascos ligeros',
  81: 'Chubascos moderados',
  82: 'Chubascos intensos',
  85: 'Nevadas ligeras',
  86: 'Nevadas intensas',
  95: 'Tormenta',
  96: 'Tormenta con granizo ligero',
  99: 'Tormenta con granizo fuerte'
};

function weatherCodeToText(code) {
  return WEATHER_CODE_MAP[code] ?? `Código ${code}`;
}

function buildGeoQuery(city, country) {
  return country?.trim() ? `${city.trim()}, ${country.trim()}` : city.trim();
}

function normalizeExternalApiError(error) {
  if (!(error instanceof Error)) {
    return String(error);
  }

  if (error.message === 'fetch failed') {
    return 'No se pudo conectar con Open-Meteo. Revisa tu conexión a internet o DNS.';
  }

  return error.message;
}

async function fetchJsonWithRetry(url, attempts = 3) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
  }

  throw lastError;
}

async function geocodeCity(city, country) {
  const query = buildGeoQuery(city, country);
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', query);
  url.searchParams.set('count', '1');
  url.searchParams.set('language', 'es');
  url.searchParams.set('format', 'json');

  let data;
  try {
    data = await fetchJsonWithRetry(url);
  } catch (error) {
    throw new Error(`Error de geocodificación: ${normalizeExternalApiError(error)}`);
  }
  const location = data?.results?.[0];

  if (!location) {
    throw new Error(`No encontré la ciudad "${query}".`);
  }

  return {
    name: location.name,
    country: location.country,
    admin1: location.admin1,
    latitude: location.latitude,
    longitude: location.longitude,
    timezone: location.timezone
  };
}

async function fetchWeather(latitude, longitude, days) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('current', 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m');
  url.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max');
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('forecast_days', String(days));

  try {
    return await fetchJsonWithRetry(url);
  } catch (error) {
    throw new Error(`Error del pronóstico: ${normalizeExternalApiError(error)}`);
  }
}

function shapeWeatherResponse(location, weather) {
  const current = weather.current;
  const daily = (weather.daily?.time || []).map((date, index) => ({
    date,
    weatherCode: weather.daily.weather_code?.[index],
    weather: weatherCodeToText(weather.daily.weather_code?.[index]),
    tempMax: weather.daily.temperature_2m_max?.[index],
    tempMin: weather.daily.temperature_2m_min?.[index],
    precipitationProbabilityMax: weather.daily.precipitation_probability_max?.[index]
  }));

  return {
    location,
    current: {
      time: current.time,
      temperature: current.temperature_2m,
      apparentTemperature: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      precipitation: current.precipitation,
      windSpeed: current.wind_speed_10m,
      weatherCode: current.weather_code,
      weather: weatherCodeToText(current.weather_code)
    },
    daily
  };
}

function formatWeatherText(result) {
  const { location, current, daily } = result;
  const lines = [
    `Clima para ${location.name}, ${location.country}${location.admin1 ? ` (${location.admin1})` : ''}`,
    `Temperatura actual: ${current.temperature} °C`,
    `Sensación térmica: ${current.apparentTemperature} °C`,
    `Condición: ${current.weather}`,
    `Humedad: ${current.humidity}%`,
    `Precipitación actual: ${current.precipitation} mm`,
    `Viento: ${current.windSpeed} km/h`,
    '',
    'Pronóstico:'
  ];

  for (const day of daily) {
    lines.push(
      `- ${day.date}: ${day.weather}. Máx ${day.tempMax} °C / Mín ${day.tempMin} °C. Prob. lluvia ${day.precipitationProbabilityMax}%`
    );
  }

  return lines.join('\n');
}

function createWeatherMcpServer() {
  const server = new McpServer(
    {
      name: 'weather-mcp-server',
      version: '1.0.0'
    },
    {
      instructions:
        'Este servidor ofrece una tool para consultar clima real. Primero busca una ciudad y luego entrega temperatura actual y pronóstico corto.'
    }
  );

  server.registerTool(
    'get_weather',
    {
      title: 'Consultar clima',
      description:
        'Busca una ciudad y devuelve el clima actual y un pronóstico corto usando Open-Meteo.',
      inputSchema: z.object({
        city: z.string().min(1, 'La ciudad es obligatoria.'),
        country: z.string().optional(),
        days: z.number().int().min(1).max(5).default(3)
      }),
      outputSchema: z.object({
        location: z.object({
          name: z.string(),
          country: z.string(),
          admin1: z.string().nullable().optional(),
          latitude: z.number(),
          longitude: z.number(),
          timezone: z.string()
        }),
        current: z.object({
          time: z.string(),
          temperature: z.number(),
          apparentTemperature: z.number(),
          humidity: z.number(),
          precipitation: z.number(),
          windSpeed: z.number(),
          weatherCode: z.number(),
          weather: z.string()
        }),
        daily: z.array(
          z.object({
            date: z.string(),
            weatherCode: z.number().nullable().optional(),
            weather: z.string(),
            tempMax: z.number().nullable().optional(),
            tempMin: z.number().nullable().optional(),
            precipitationProbabilityMax: z.number().nullable().optional()
          })
        )
      }),
      annotations: {
        title: 'Consultar clima',
        readOnlyHint: true,
        openWorldHint: true
      }
    },
    async ({ city, country, days }) => {
      const location = await geocodeCity(city, country);
      const rawWeather = await fetchWeather(location.latitude, location.longitude, days);
      const result = shapeWeatherResponse(location, rawWeather);

      return {
        content: [
          {
            type: 'text',
            text: formatWeatherText(result)
          }
        ],
        structuredContent: result
      };
    }
  );

  server.registerResource(
    'example-cities',
    'weather://cities/examples',
    {
      title: 'Ciudades de ejemplo',
      description: 'Lista corta de ciudades para probar la tool de clima.',
      mimeType: 'application/json'
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              examples: [
                { city: 'Medellín', country: 'Colombia' },
                { city: 'Bogotá', country: 'Colombia' },
                { city: 'Madrid', country: 'España' },
                { city: 'Tokyo', country: 'Japan' }
              ]
            },
            null,
            2
          )
        }
      ]
    })
  );

  server.registerResource(
    'city-help',
    new ResourceTemplate('weather://city/{city}/help', {
      list: async () => ({
        resources: [
          { uri: 'weather://city/medellin/help', name: 'Ayuda Medellín' },
          { uri: 'weather://city/bogota/help', name: 'Ayuda Bogotá' }
        ]
      })
    }),
    {
      title: 'Ayuda por ciudad',
      description: 'Consejo rápido para probar la búsqueda de ciudades.',
      mimeType: 'text/plain'
    },
    async (uri, { city }) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/plain',
          text: `Prueba la tool get_weather con city="${city}" y, si hace falta, agrega country.`
        }
      ]
    })
  );

  server.registerPrompt(
    'weather-briefing',
    {
      title: 'Resumen de clima',
      description: 'Genera un texto breve para presentar el pronóstico de una ciudad.',
      argsSchema: {
        city: z.string(),
        tone: z.string().optional()
      }
    },
    ({ city, tone = 'claro y breve' }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Redacta un resumen ${tone} del clima para ${city}. Usa la tool get_weather si necesitas datos actuales.`
          }
        }
      ]
    })
  );

  return server;
}

const app = createMcpExpressApp({ host: HOST });
app.use(
  cors({
    origin: true,
    credentials: false,
    methods: ['GET', 'POST', 'DELETE'],
    exposedHeaders: ['Mcp-Session-Id', 'Mcp-Protocol-Version']
  })
);
app.use(express.json());
app.use(express.static('public'));

const sessions = new Map();

function getSessionId(req) {
  const value = req.headers['mcp-session-id'];
  return Array.isArray(value) ? value[0] : value;
}

app.all(MCP_PATH, async (req, res) => {
  const method = req.method.toUpperCase();
  const sessionId = getSessionId(req);

  try {
    if (method === 'POST') {
      let entry = sessionId ? sessions.get(sessionId) : undefined;
      const isNewInitialization = !entry && !sessionId && isInitializeRequest(req.body);

      if (!entry) {
        if (sessionId) {
          res.status(404).json({ error: 'Sesión MCP no encontrada.' });
          return;
        }

        if (!isNewInitialization) {
          res.status(400).json({ error: 'Se esperaba una solicitud initialize para crear la sesión MCP.' });
          return;
        }

        const server = createWeatherMcpServer();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID()
        });

        entry = { server, transport };

        transport.onclose = () => {
          if (transport.sessionId) {
            sessions.delete(transport.sessionId);
          }
        };

        transport.onerror = (error) => {
          console.error('Error en transporte MCP:', error);
        };

        await server.connect(transport);
      }

      await entry.transport.handleRequest(req, res, req.body);

      if (isNewInitialization && entry.transport.sessionId) {
        sessions.set(entry.transport.sessionId, entry);
      }

      return;
    }

    if (method === 'GET' || method === 'DELETE') {
      if (!sessionId) {
        res.status(400).json({ error: 'Falta el header Mcp-Session-Id.' });
        return;
      }

      const entry = sessions.get(sessionId);
      if (!entry) {
        res.status(404).json({ error: 'Sesión MCP no encontrada.' });
        return;
      }

      await entry.transport.handleRequest(req, res);
      return;
    }

    res.status(405).json({ error: 'Método no permitido.' });
  } catch (error) {
    console.error('Error manejando MCP:', error);
    if (!res.headersSent) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Error interno en el endpoint MCP.'
      });
    }
  }
});

async function callWeatherToolThroughMcp({ city, country, days }) {
  const client = new Client({
    name: 'weather-web-host',
    version: '1.0.0'
  });

  const transport = new StreamableHTTPClientTransport(new URL(`http://${HOST}:${PORT}${MCP_PATH}`));

  try {
    await client.connect(transport);
    const result = await client.callTool({
      name: 'get_weather',
      arguments: { city, country, days }
    });

    const text = Array.isArray(result.content)
      ? result.content
          .filter((item) => item.type === 'text')
          .map((item) => item.text)
          .join('\n\n')
      : '';

    return {
      text,
      structuredContent: result.structuredContent ?? null,
      isError: result.isError ?? false,
      sessionId: transport.sessionId ?? null
    };
  } finally {
    try {
      await transport.terminateSession();
    } catch {
      // no-op
    }
    await client.close().catch(() => {});
  }
}

async function inspectMcpCapabilities() {
  const client = new Client({
    name: 'weather-web-host-inspector',
    version: '1.0.0'
  });
  const transport = new StreamableHTTPClientTransport(new URL(`http://${HOST}:${PORT}${MCP_PATH}`));

  try {
    await client.connect(transport);

    const [toolsResult, resourcesResult, promptsResult] = await Promise.all([
      client.listTools(),
      client.listResources(),
      client.listPrompts()
    ]);

    return {
      instructions: client.getInstructions() ?? '',
      tools: toolsResult.tools,
      resources: resourcesResult.resources,
      prompts: promptsResult.prompts,
      sessionId: transport.sessionId ?? null
    };
  } finally {
    try {
      await transport.terminateSession();
    } catch {
      // no-op
    }
    await client.close().catch(() => {});
  }
}

app.get('/api/mcp-info', async (_req, res) => {
  try {
    const data = await inspectMcpCapabilities();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'No se pudo inspeccionar el servidor MCP.' });
  }
});

app.post('/api/weather', async (req, res) => {
  const schema = z.object({
    city: z.string().min(1, 'La ciudad es obligatoria.'),
    country: z.string().optional(),
    days: z.coerce.number().int().min(1).max(5).default(3)
  });

  try {
    const body = schema.parse(req.body ?? {});
    const data = await callWeatherToolThroughMcp(body);

    if (data.isError) {
      res.status(400).json(data);
      return;
    }

    res.json(data);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Solicitud inválida.' });
  }
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

const httpServer = app.listen(PORT, HOST, () => {
  console.log(`Servidor web: http://${HOST}:${PORT}`);
  console.log(`Endpoint MCP: http://${HOST}:${PORT}${MCP_PATH}`);
});

async function shutdown() {
  httpServer.close();

  for (const [sessionId, entry] of sessions.entries()) {
    await entry.transport.close().catch(() => {});
    await entry.server.close().catch(() => {});
    sessions.delete(sessionId);
  }

  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
