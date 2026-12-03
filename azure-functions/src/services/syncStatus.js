const {
  BlobServiceClient
} = require("@azure/storage-blob");

const {
  ManagedIdentityCredential
} = require("@azure/identity");

async function saveSyncStatus(status) {
  const clientId =
    process.env.AzureWebJobsStorage__clientId;

  const endpoint =
    process.env.AzureWebJobsStorage__blobServiceUri;

  if (!clientId || !endpoint) {
    throw new Error("Storage identity settings missing");
  }

  const credential = new ManagedIdentityCredential({
    clientId
  });

  const service = new BlobServiceClient(
    endpoint,
    credential
  );

  const container = service.getContainerClient(
    "fraud-sync-status"
  );

  await container.createIfNotExists();

  const blob = container.getBlockBlobClient(
    "latest-sync.json"
  );

  const body = JSON.stringify({
    ...status,
    recordedAt: new Date().toISOString()
  }, null, 2);

  await blob.upload(
    body,
    Buffer.byteLength(body),
    {
      blobHTTPHeaders: {
        blobContentType: "application/json"
      }
    }
  );
}

module.exports = { saveSyncStatus };
