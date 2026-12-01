
const express = require("express");
const crypto = require("crypto");
const { sql, poolPromise } = require("../db");

const router = express.Router();

// Estados permitidos
const estadosPermitidos = [
    "Registrado",
    "En envío",
    "Entregado"
];

// Registrar un envío
router.post("/", async (req, res) => {
    const {
        remitente,
        destinatario,
        telefonoRemitente,
        telefonoDestinatario,
        correoRemitente,
        correoDestinatario,
        origen,
        destino,
        descripcion
    } = req.body;

    if (!remitente || !destinatario || !origen || !destino) {
        return res.status(400).json({
            mensaje: "Completa los datos obligatorios del envío."
        });
    }

    let transaction;

    try {
        const pool = await poolPromise;
        transaction = new sql.Transaction(pool);

        await transaction.begin();

        // Registrar remitente
        let resultado = await transaction.request()
            .input("Nombres", sql.NVarChar(100), remitente)
            .input("Apellidos", sql.NVarChar(100), "")
            .input("Telefono", sql.NVarChar(20), telefonoRemitente || null)
            .input("Correo", sql.NVarChar(150), correoRemitente || null)
            .query(`
                INSERT INTO Clientes
                    (Nombres, Apellidos, Telefono, Correo)
                VALUES
                    (@Nombres, @Apellidos, @Telefono, @Correo);

                SELECT SCOPE_IDENTITY() AS ClienteID;
            `);

        const remitenteID = resultado.recordset[0].ClienteID;

        // Registrar destinatario
        resultado = await transaction.request()
            .input("Nombres", sql.NVarChar(100), destinatario)
            .input("Apellidos", sql.NVarChar(100), "")
            .input("Telefono", sql.NVarChar(20), telefonoDestinatario || null)
            .input("Correo", sql.NVarChar(150), correoDestinatario || null)
            .query(`
                INSERT INTO Clientes
                    (Nombres, Apellidos, Telefono, Correo)
                VALUES
                    (@Nombres, @Apellidos, @Telefono, @Correo);

                SELECT SCOPE_IDENTITY() AS ClienteID;
            `);

        const destinatarioID = resultado.recordset[0].ClienteID;

        // Generar código de seguimiento
        const codigo = "ENV-" + crypto.randomBytes(5)
            .toString("hex").toUpperCase();

        // Registrar envío
        resultado = await transaction.request()
            .input("Codigo", sql.VarChar(30), codigo)
            .input("RemitenteID", sql.Int, remitenteID)
            .input("DestinatarioID", sql.Int, destinatarioID)
            .input("Origen", sql.NVarChar(250), origen)
            .input("Destino", sql.NVarChar(250), destino)
            .input("Descripcion", sql.NVarChar(500), descripcion || null)
            .query(`
                INSERT INTO Envios (
                    CodigoSeguimiento,
                    ClienteRemitenteID,
                    ClienteDestinatarioID,
                    DireccionOrigen,
                    DireccionDestino,
                    Descripcion
                )
                VALUES (
                    @Codigo,
                    @RemitenteID,
                    @DestinatarioID,
                    @Origen,
                    @Destino,
                    @Descripcion
                );

                SELECT SCOPE_IDENTITY() AS EnvioID;
            `);

        const envioID = resultado.recordset[0].EnvioID;

        // Registrar primer estado
        await transaction.request()
            .input("EnvioID", sql.Int, envioID)
            .input("Estado", sql.VarChar(20), "Registrado")
            .input("Observacion", sql.NVarChar(300), "Registro inicial del envío")
            .query(`
                INSERT INTO HistorialEstados
                    (EnvioID, Estado, Observacion)
                VALUES
                    (@EnvioID, @Estado, @Observacion);
            `);

        await transaction.commit();

        res.status(201).json({
            mensaje: "Envío registrado correctamente",
            codigoSeguimiento: codigo,
            envioID: envioID
        });

    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error("Error al deshacer transacción:", rollbackError);
            }
        }

        console.error("Error al registrar envío:", error);

        res.status(500).json({
            mensaje: "No se pudo registrar el envío.",
            error: error.message
        });
    }
});

// Consultar envío por código
router.get("/:codigo", async (req, res) => {
    try {
        const pool = await poolPromise;

        const resultado = await pool.request()
            .input("Codigo", sql.VarChar(30), req.params.codigo)
            .query(`
                SELECT
                    E.EnvioID,
                    E.CodigoSeguimiento,
                    E.DireccionOrigen,
                    E.DireccionDestino,
                    E.Descripcion,
                    E.Estado,
                    E.FechaRegistro,
                    E.FechaActualizacion,
                    R.Nombres AS Remitente,
                    D.Nombres AS Destinatario
                FROM Envios E
                INNER JOIN Clientes R
                    ON E.ClienteRemitenteID = R.ClienteID
                LEFT JOIN Clientes D
                    ON E.ClienteDestinatarioID = D.ClienteID
                WHERE E.CodigoSeguimiento = @Codigo;
            `);

        if (resultado.recordset.length === 0) {
            return res.status(404).json({
                mensaje: "No se encontró el envío."
            });
        }

        const envio = resultado.recordset[0];

        const historial = await pool.request()
            .input("EnvioID", sql.Int, envio.EnvioID)
            .query(`
                SELECT Estado, FechaCambio, Observacion
                FROM HistorialEstados
                WHERE EnvioID = @EnvioID
                ORDER BY FechaCambio ASC;
            `);

        res.json({
            envio,
            historial: historial.recordset
        });

    } catch (error) {
        console.error("Error al consultar envío:", error);

        res.status(500).json({
            mensaje: "Error al consultar el envío."
        });
    }
});

// Actualizar estado del envío
router.patch("/:codigo/estado", async (req, res) => {
    const { estado, observacion } = req.body;

    if (!estadosPermitidos.includes(estado)) {
        return res.status(400).json({
            mensaje: "El estado indicado no es válido."
        });
    }

    let transaction;

    try {
        const pool = await poolPromise;
        transaction = new sql.Transaction(pool);

        await transaction.begin();

        const resultado = await transaction.request()
            .input("Codigo", sql.VarChar(30), req.params.codigo)
            .query(`
                SELECT EnvioID
                FROM Envios
                WHERE CodigoSeguimiento = @Codigo;
            `);

        if (resultado.recordset.length === 0) {
            await transaction.rollback();

            return res.status(404).json({
                mensaje: "No se encontró el envío."
            });
        }

        const envioID = resultado.recordset[0].EnvioID;

        await transaction.request()
            .input("EnvioID", sql.Int, envioID)
            .input("Estado", sql.VarChar(20), estado)
            .query(`
                UPDATE Envios
                SET Estado = @Estado,
                    FechaActualizacion = SYSDATETIME()
                WHERE EnvioID = @EnvioID;
            `);

        await transaction.request()
            .input("EnvioID", sql.Int, envioID)
            .input("Estado", sql.VarChar(20), estado)
            .input("Observacion", sql.NVarChar(300), observacion || null)
            .query(`
                INSERT INTO HistorialEstados
                    (EnvioID, Estado, Observacion)
                VALUES
                    (@EnvioID, @Estado, @Observacion);
            `);

        await transaction.commit();

        res.json({
            mensaje: "Estado actualizado correctamente",
            codigoSeguimiento: req.params.codigo,
            nuevoEstado: estado
        });

    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error("Error al deshacer transacción:", rollbackError);
            }
        }

        console.error("Error al actualizar estado:", error);

        res.status(500).json({
            mensaje: "No se pudo actualizar el estado."
        });
    }
});

module.exports = router;
