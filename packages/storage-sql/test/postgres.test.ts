import { storageContract } from "./contract.js";
import { serverTarget } from "./support.js";

const url = process.env.RADAR_TEST_PG_URL;
storageContract("postgres", serverTarget(url ?? "postgres://skip"), { skip: !url });
