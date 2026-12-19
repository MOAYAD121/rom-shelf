"use strict";

const path = require("node:path");
const { SQLiteStore } = require("./Database");
const { DownloadManager } = require("./DownloadManager");
const { HttpDownloader } = require("./HttpDownloader");
const { TorrentDownloader } = require("./TorrentDownloader");
const { Logger } = require("./Logger");
const { STATUS } = require("./DownloadTask");

function createDownloadManager(options = {}) {
  const root = options.root || path.join(process.cwd(), "rom-shelf-downloads");
  const logger = options.logger || new Logger({ file: options.logFile || path.join(root, "download-engine.log") });
  const store = options.store || new SQLiteStore(options.database || path.join(root, "downloads.sqlite"));
  const manager = new DownloadManager({ ...options, store, logger, downloadDir: options.downloadDir || path.join(root, "files") });
  manager.store = store;
  manager.logger = logger;
  return manager;
}

module.exports = {
  createDownloadManager,
  SQLiteStore,
  DownloadManager,
  HttpDownloader,
  TorrentDownloader,
  Logger,
  STATUS
};
