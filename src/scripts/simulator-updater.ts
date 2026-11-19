/** Dedicated catalog worker; no Discord login and no simulated/user game actions. */
import { startSimulatorUpdates } from "../utilities/hsr/simulator/update.js";

startSimulatorUpdates(true);
console.log("[Simulator] Scheduled catalog and artwork updates started.");
