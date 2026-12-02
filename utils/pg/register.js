// Side-effect import: must be the FIRST import of server.js / test preloads so that every model file
// that runs afterwards gets Postgres-backed models.
import { installMongooseBridge } from "./mongooseBridge.js";

installMongooseBridge();
