// Mock TIBCO response envelope.
//
// Real enterprise service buses usually wrap every response in a header (transaction id,
// time, system) and a status block. The mock does the same, so the SWVP API wrapper has
// realistic work to do: check the status, unwrap the body and hide internal details.
// Everything this service returns is synthetic.

import { randomUUID } from "node:crypto";

/**
 * Builds a successful ESB response.
 * @param {string} system Source system name, such as "CIS" or "OMS".
 * @param {string} operation Operation name, such as "Ping".
 * @param {object} body Operation result.
 * @returns {object} The envelope.
 */
export function ok(system, operation, body) {
  return {
    header: header(system, operation),
    status: { code: "0000", message: "SUCCESS" },
    body,
  };
}

/**
 * Builds a business refusal or error response.
 * @param {string} system Source system name.
 * @param {string} operation Operation name.
 * @param {string} code ESB status code, such as "4010" (unauthorized).
 * @param {string} message Human-readable reason.
 * @returns {object} The envelope.
 */
export function fail(system, operation, code, message) {
  return {
    header: header(system, operation),
    status: { code, message },
    body: null,
  };
}

function header(system, operation) {
  return {
    transactionId: randomUUID(),
    timestamp: new Date().toISOString(),
    system,
    operation,
    environment: "MOCK-SYNTHETIC",
  };
}
