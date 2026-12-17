import { storageContract } from "./contract.js";
import { sqliteMemory } from "./support.js";

storageContract("sqlite", sqliteMemory);
