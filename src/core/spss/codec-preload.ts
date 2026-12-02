import tables from "./codecs/codec-data.json" with { type: "json" };
import windows from "./codecs/windows-codepages.json" with { type: "json" };
import local from "./codecs/local-codepages.json" with { type: "json" };
import {
  registerGbTables,
  registerLocalTables,
  registerWindowsTables,
  type GbCodecTables,
  type LocalCodecTables,
  type WindowsCodecTables,
} from "./codec.js";

registerGbTables(tables as unknown as GbCodecTables);
registerWindowsTables(windows as unknown as WindowsCodecTables);
registerLocalTables(local as unknown as LocalCodecTables);
