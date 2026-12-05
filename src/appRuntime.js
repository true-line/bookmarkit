import { createContext, useContext } from "react";
import { STORE_TYPES } from "./stores/index.js";

export const EXTENSION_RUNTIME = Object.freeze({ web: false, storeType: STORE_TYPES.LOCAL });
export const WEB_RUNTIME = Object.freeze({ web: true, storeType: STORE_TYPES.INDEXED_DB });

export const AppRuntime = createContext(EXTENSION_RUNTIME);
export const useAppRuntime = () => useContext(AppRuntime);
