const form = document.getElementById('weather-form');
const fillDemoButton = document.getElementById('fill-demo');
const loadCapabilitiesButton = document.getElementById('load-capabilities');
const jsonOutput = document.getElementById('json-output');
const textOutput = document.getElementById('text-output');
const capabilitiesContainer = document.getElementById('capabilities');

function setLoadingState(isLoading) {
  form.querySelector('button[type="submit"]').disabled = isLoading;
  form.querySelector('button[type="submit"]').textContent = isLoading
    ? 'Consultando…'
    : 'Consultar usando MCP';
}

function renderCapabilities(data) {
  const tools = data.tools?.map((tool) => `<li><strong>${tool.name}</strong>: ${tool.description || 'Sin descripción'}</li>`).join('') || '<li>No hay tools.</li>';
  const resources = data.resources?.map((resource) => `<li><strong>${resource.name || resource.uri}</strong>: ${resource.uri}</li>`).join('') || '<li>No hay resources.</li>';
  const prompts = data.prompts?.map((prompt) => `<li><strong>${prompt.name}</strong>: ${prompt.description || 'Sin descripción'}</li>`).join('') || '<li>No hay prompts.</li>';

  capabilitiesContainer.innerHTML = `
    <div class="capability-box">
      <h3>Instrucciones del servidor</h3>
      <p>${data.instructions || 'Sin instrucciones.'}</p>
    </div>
    <div class="capability-box">
      <h3>Tools</h3>
      <ul>${tools}</ul>
    </div>
    <div class="capability-box">
      <h3>Resources</h3>
      <ul>${resources}</ul>
    </div>
    <div class="capability-box">
      <h3>Prompts</h3>
      <ul>${prompts}</ul>
    </div>
  `;
}

fillDemoButton.addEventListener('click', () => {
  document.getElementById('city').value = 'Medellín';
  document.getElementById('country').value = 'Colombia';
  document.getElementById('days').value = '3';
});

loadCapabilitiesButton.addEventListener('click', async () => {
  capabilitiesContainer.innerHTML = '<p class="muted">Consultando capacidades MCP…</p>';

  try {
    const response = await fetch('/api/mcp-info');
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'No se pudieron cargar las capacidades MCP.');
    }

    renderCapabilities(data);
  } catch (error) {
    capabilitiesContainer.innerHTML = `<p class="error">${error.message}</p>`;
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  setLoadingState(true);
  jsonOutput.textContent = 'Consultando…';
  textOutput.textContent = 'Consultando…';

  const payload = {
    city: document.getElementById('city').value,
    country: document.getElementById('country').value,
    days: Number(document.getElementById('days').value)
  };

  try {
    const response = await fetch('/api/weather', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || data.text || 'No se pudo consultar el clima.');
    }

    jsonOutput.textContent = JSON.stringify(data.structuredContent, null, 2);
    textOutput.textContent = data.text || 'La tool no devolvió texto.';
  } catch (error) {
    jsonOutput.textContent = 'Error';
    textOutput.textContent = error.message;
  } finally {
    setLoadingState(false);
  }
});
