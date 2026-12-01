
const sql = require("mssql/msnodesqlv8");

const config = {
    server: "localhost",
    database: "SistemaEnvios",

    // Usar el controlador ODBC instalado
    driver: "ODBC Driver 18 for SQL Server",

    options: {
        trustedConnection: true,
        trustServerCertificate: true
    }
};

const poolPromise = new sql.ConnectionPool(config)
    .connect()
    .then(pool => {
        console.log("Conectado correctamente a SQL Server");
        return pool;
    })
    .catch(error => {
        console.error("Error al conectar con SQL Server:");
        console.error(error.message);
        throw error;
    });

module.exports = {
    sql,
    poolPromise
};
