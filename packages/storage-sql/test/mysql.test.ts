import { storageContract } from "./contract.js";
import { serverTarget } from "./support.js";

const url = process.env.RADAR_TEST_MYSQL_URL;
storageContract("mysql", serverTarget(url ?? "mysql://skip"), { skip: !url });
