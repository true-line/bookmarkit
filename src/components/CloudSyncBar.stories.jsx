import React from "react";
import CloudSyncBar from "./CloudSyncBar.jsx";

export default {
  title: "App/CloudSyncBar",
  component: CloudSyncBar,
  args: {
    onOpenSync: () => {},
  },
};

export const Starting = {
  args: {
    cloudSync: {
      configured: true,
      enabled: true,
      status: "starting",
      progress: null,
      error: null,
    },
  },
};

export const Pulling = {
  args: {
    cloudSync: {
      configured: true,
      enabled: true,
      status: "syncing",
      progress: { phase: "pulling", done: 50, total: 120 },
      error: null,
    },
  },
};

export const Adopting = {
  args: {
    cloudSync: {
      configured: true,
      enabled: true,
      status: "syncing",
      progress: { phase: "adopting", done: 25, total: 75 },
      error: null,
    },
  },
};

export const Error = {
  args: {
    cloudSync: {
      configured: true,
      enabled: true,
      status: "error",
      progress: null,
      error: "Network timeout while reading Firestore",
    },
  },
};
