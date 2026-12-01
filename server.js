
const express = require("express");
const path = require("path");

const app = express();
const enviosRoutes = require("./routes/envios");
const PORT = 3000;

app.use(express.json());
app.use("/api/envios", enviosRoutes);

app.use(express.static(path.join(__dirname, "frontend")));

app.get("/api/estado", (req, res) => {
    res.json({
        mensaje: "Servidor de EnvíosExpress funcionando correctamente"
    });
});

app.listen(PORT, () => {
    console.log(`Servidor funcionando en http://localhost:${PORT}`);
});
