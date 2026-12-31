import { safeStorage } from "electron";
import {
  type DeviceVaultDocument,
  type DeviceVaultEntry,
  type DeviceVaultItemView,
  deviceVaultItems,
  isDeviceVault,
  parseDeviceVault,
  putDeviceVaultEntry,
  removeDeviceVaultEntry,
} from "../shared/device-vault-model.ts";
import { JsonFile } from "./store.ts";

export class SecretVault {
  private readonly file: JsonFile;

  constructor(
    path: string,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {
    this.file = new JsonFile(path, isDeviceVault);
  }

  private load(): DeviceVaultDocument {
    const document = parseDeviceVault(this.file.read());
    if (this.file.unreadable) throw this.file.unreadable;
    return document;
  }

  private requireKeychain(): void {
    if (!this.available())
      throw new Error("local_keychain_unavailable: the operating system keychain is not available");
  }

  private decrypt(entry: DeviceVaultEntry): string | null {
    try {
      return safeStorage.decryptString(Buffer.from(entry.sealed, "base64"));
    } catch {
      return null;
    }
  }

  available(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  opens(name: string): boolean {
    const entry = this.load().items[name];
    if (!entry) return false;
    this.requireKeychain();
    return this.decrypt(entry) !== null;
  }

  get(name: string): string | null {
    const entry = this.load().items[name];
    if (!entry) return null;
    this.requireKeychain();
    const value = this.decrypt(entry);
    if (value === null)
      throw new Error("local_keychain_refused: the operating system keychain cannot open an item");
    return value;
  }

  set(name: string, value: string | null): void {
    const document = this.load();
    if (value === null) {
      this.file.write(removeDeviceVaultEntry(document, name));
      return;
    }
    this.requireKeychain();
    const sealed = safeStorage.encryptString(value).toString("base64");
    const previous = document.items[name];
    if (previous && this.decrypt(previous) === null) this.file.keepCopy();
    this.file.write(putDeviceVaultEntry(document, name, sealed, this.now()));
  }

  list(): DeviceVaultItemView[] {
    return deviceVaultItems(this.load());
  }
}
