const express = require('express');
const path = require('path');
const app = express();

// ✅ Servir archivos estáticos desde 'public'
app.use(express.static('public'));

// Ruta de estado (opcional)
app.get('/status', (req, res) => {
  res.send('🟢 Bot está activo!');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});
