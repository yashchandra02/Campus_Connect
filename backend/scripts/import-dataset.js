require("dotenv").config();
const path = require("path");
const { initializeDatabase, closeDatabase, getClient, getDbPath } = require("../database");
const { importMasterDataset, DEFAULT_DATASET_CSV_PATH } = require("../services/datasetImporter");

async function main() {
  const customArg = process.argv[2];
  const csvPath = customArg ? path.resolve(customArg) : DEFAULT_DATASET_CSV_PATH;

  await initializeDatabase({ skipDataset: true });
  const summary = await importMasterDataset({ csvPath });

  console.log(`Database client: ${getClient()} (${getDbPath()})`);
  console.log("Master dataset import complete:", JSON.stringify(summary));
}

main()
  .catch(err => {
    console.error("Failed to import dataset:", err.message || err);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
