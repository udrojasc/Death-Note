import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const supervisors = ["Frank Carrion", "Yudy Cordova", "Josue Antuares", "Ulises Rojas"];
const rl = createInterface({ input: stdin, output: stdout });
const credentials = {};

try {
  for (const supervisor of supervisors) {
    const password = await rl.question("Contraseña para " + supervisor + ": ");
    const confirmation = await rl.question("Repítela para confirmar: ");
    if (password !== confirmation) throw new Error("Las contraseñas no coinciden para " + supervisor + ".");
    if (password.length < 12) throw new Error("Usa al menos 12 caracteres para " + supervisor + ".");
    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(password, salt, 64).toString("hex");
    credentials[supervisor] = { salt, hash };
    stdout.write("Credencial protegida generada para " + supervisor + ".\n");
  }
  stdout.write("\nCopia únicamente esta cadena al entorno SUPERVISOR_PASSWORDS_JSON de Vercel:\n");
  stdout.write(JSON.stringify(credentials) + "\n");
} finally {
  rl.close();
}
