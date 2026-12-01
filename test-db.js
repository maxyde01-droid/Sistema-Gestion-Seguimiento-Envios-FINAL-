
const { poolPromise } = require("./db");

async function probarConexion() {
    try {
        const pool = await poolPromise;

        const resultado = await pool.request().query(`
            SELECT
                DB_NAME() AS BaseDatos,
                GETDATE() AS FechaServidor
        `);

        console.log("CONEXIÓN EXITOSA");
        console.log(resultado.recordset);

        await pool.close();
    } catch (error) {
        console.error("No se pudo conectar:");
        console.error(error.message);
        process.exitCode = 1;
    }
}

probarConexion();
