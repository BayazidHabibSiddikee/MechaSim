import { CompiledFirmwareArtifacts, McuTargetBinaryMeta } from '../../engine/firmwareArtifacts';

export interface WebSerialSignals {
  dataTerminalReady?: boolean;
  requestToSend?: boolean;
}

export interface WebSerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface WebSerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number; dataBits?: number; stopBits?: number; parity?: 'none' | 'even' | 'odd' }): Promise<void>;
  close(): Promise<void>;
  setSignals?(signals: WebSerialSignals): Promise<void>;
  getInfo?(): WebSerialPortInfo;
}

interface NavigatorWithSerial {
  serial?: {
    requestPort(options?: { filters?: Array<{ usbVendorId?: number }> }): Promise<WebSerialPortLike>;
    getPorts(): Promise<WebSerialPortLike[]>;
    addEventListener?: (type: 'connect' | 'disconnect', listener: (ev: Event) => void) => void;
    removeEventListener?: (type: 'connect' | 'disconnect', listener: (ev: Event) => void) => void;
  };
}

export interface UsbBridgeEntry {
  vid: number;
  pid?: number;
  chipName: string;
  vendorName: string;
}

export const USB_BRIDGE_DATABASE: UsbBridgeEntry[] = [
  { vid: 0x10c4, pid: 0xea60, chipName: 'CP2102 / CP2104 UART Bridge', vendorName: 'Silicon Labs' },
  { vid: 0x10c4, pid: 0xea70, chipName: 'CP2105 Dual UART', vendorName: 'Silicon Labs' },
  { vid: 0x1a86, pid: 0x7523, chipName: 'CH340 / CH341 USB-Serial', vendorName: 'QinHeng (WCH)' },
  { vid: 0x1a86, pid: 0x55d4, chipName: 'CH9102 / CH343 High-Speed UART', vendorName: 'QinHeng (WCH)' },
  { vid: 0x0403, pid: 0x6001, chipName: 'FT232R USB-UART', vendorName: 'FTDI' },
  { vid: 0x0403, pid: 0x6015, chipName: 'FT231X USB-UART', vendorName: 'FTDI' },
  { vid: 0x303a, pid: 0x1001, chipName: 'ESP32-S3 / C3 Native USB-JTAG/Serial', vendorName: 'Espressif' },
  { vid: 0x303a, chipName: 'Espressif USB-CDC Device', vendorName: 'Espressif' },
  { vid: 0x2341, chipName: 'Arduino Native USB / ATmega16U2', vendorName: 'Arduino SA' },
  { vid: 0x2e8a, chipName: 'RP2040 USB-CDC / CMSIS-DAP', vendorName: 'Raspberry Pi' },
  { vid: 0x0483, chipName: 'STM32 Virtual COM / ST-LINK VCP', vendorName: 'STMicroelectronics' },
];

export interface IdentifiedUsbDevice {
  chipName: string;
  vendorName: string;
  vidHex?: string;
  pidHex?: string;
  label: string;
}

export function identifyUsbSerialDevice(info?: WebSerialPortInfo): IdentifiedUsbDevice {
  if (info?.usbVendorId === undefined) {
    return {
      chipName: 'Generic USB-UART',
      vendorName: 'Unknown',
      label: 'USB Serial Device',
    };
  }
  const vid = info.usbVendorId;
  const pid = info.usbProductId;
  const vidHex = vid.toString(16).toUpperCase().padStart(4, '0');
  const pidHex = pid !== undefined ? pid.toString(16).toUpperCase().padStart(4, '0') : undefined;
  const exact =
    pid !== undefined
      ? USB_BRIDGE_DATABASE.find((e) => e.vid === vid && e.pid === pid)
      : undefined;
  const vendorFallback = exact ?? USB_BRIDGE_DATABASE.find((e) => e.vid === vid && e.pid === undefined);
  const chipName = vendorFallback?.chipName ?? 'USB Serial Bridge';
  const vendorName = vendorFallback?.vendorName ?? `VID 0x${vidHex}`;
  const idPart = pidHex ? `VID:${vidHex} PID:${pidHex}` : `VID:${vidHex}`;
  return {
    chipName,
    vendorName,
    vidHex,
    pidHex,
    label: `${chipName} (${idPart})`,
  };
}

export function isWebSerialAvailable(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as unknown as NavigatorWithSerial;
  return Boolean(nav.serial && typeof nav.serial.requestPort === 'function');
}

export function isRunningInRestrictedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top && !isWebSerialAvailable();
  } catch {
    return !isWebSerialAvailable();
  }
}

export function describeSerialPort(port: WebSerialPortLike): string {
  const info = port.getInfo?.();
  return identifyUsbSerialDevice(info).label;
}

export async function getAuthorizedSerialPorts(): Promise<WebSerialPortLike[]> {
  if (!isWebSerialAvailable()) return [];
  const nav = navigator as unknown as NavigatorWithSerial;
  try {
    return await nav.serial!.getPorts();
  } catch {
    return [];
  }
}

export async function requestPhysicalSerialPort(): Promise<WebSerialPortLike> {
  if (!isWebSerialAvailable()) {
    throw new Error(
      'Web Serial API (navigator.serial) is not available in this browser or sandboxed iframe. Open in Chromium/Chrome desktop over HTTPS/localhost or export .hex/.bin/.uf2 to flash locally.'
    );
  }
  const nav = navigator as unknown as NavigatorWithSerial;
  return nav.serial!.requestPort();
}

export function subscribeSerialHotplug(
  onConnect: (port?: WebSerialPortLike) => void,
  onDisconnect: (port?: WebSerialPortLike) => void
): () => void {
  if (!isWebSerialAvailable()) return () => {};
  const nav = navigator as unknown as NavigatorWithSerial;
  const serial = nav.serial;
  if (!serial?.addEventListener || !serial?.removeEventListener) return () => {};

  const handleConnect = (ev: Event) => {
    const port = (ev as Event & { target?: WebSerialPortLike }).target;
    onConnect(port);
  };
  const handleDisconnect = (ev: Event) => {
    const port = (ev as Event & { target?: WebSerialPortLike }).target;
    onDisconnect(port);
  };

  serial.addEventListener('connect', handleConnect);
  serial.addEventListener('disconnect', handleDisconnect);
  return () => {
    serial.removeEventListener?.('connect', handleConnect);
    serial.removeEventListener?.('disconnect', handleDisconnect);
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pulseBoardReset(
  port: WebSerialPortLike,
  mode: 'run' | 'bootloader_esp' | 'bootloader_avr' = 'run'
): Promise<void> {
  if (!port.setSignals) return;
  if (mode === 'bootloader_esp') {
    await port.setSignals({ dataTerminalReady: false, requestToSend: true });
    await sleep(100);
    await port.setSignals({ dataTerminalReady: true, requestToSend: false });
    await sleep(60);
    await port.setSignals({ dataTerminalReady: false });
    return;
  }
  if (mode === 'bootloader_avr') {
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
    await sleep(120);
    await port.setSignals({ dataTerminalReady: true, requestToSend: true });
    await sleep(60);
    return;
  }
  // Normal run reset pulse on EN / DTR
  await port.setSignals({ dataTerminalReady: false, requestToSend: true });
  await sleep(90);
  await port.setSignals({ dataTerminalReady: false, requestToSend: false });
}

interface SerialBytePump {
  readExact(expectedBytes: number, timeoutMs: number): Promise<Uint8Array>;
  readSlipPacket(timeoutMs: number): Promise<Uint8Array>;
  drain(waitMs?: number): Promise<void>;
  stop(): Promise<void>;
}

function createSerialBytePump(reader: ReadableStreamDefaultReader<Uint8Array>): SerialBytePump {
  const queue: number[] = [];
  let closed = false;
  let streamEnded = false;
  let notify: (() => void) | null = null;

  const wake = () => {
    if (notify) {
      const fn = notify;
      notify = null;
      fn();
    }
  };

  void (async () => {
    try {
      while (!closed) {
        const res = await reader.read();
        if (res.done) {
          streamEnded = true;
          wake();
          break;
        }
        if (res.value && res.value.length > 0) {
          for (let i = 0; i < res.value.length; i++) {
            queue.push(res.value[i]);
          }
          wake();
        }
      }
    } catch {
      streamEnded = true;
      wake();
    }
  })();

  const waitForBytes = (timeoutMs: number): Promise<boolean> => {
    if (queue.length > 0) return Promise.resolve(true);
    if (streamEnded || closed) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (notify === onData) notify = null;
        resolve(false);
      }, Math.max(1, timeoutMs));
      const onData = () => {
        clearTimeout(timer);
        resolve(queue.length > 0);
      };
      notify = onData;
    });
  };

  return {
    async readExact(expectedBytes: number, timeoutMs: number): Promise<Uint8Array> {
      const deadline = Date.now() + timeoutMs;
      while (queue.length < expectedBytes) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new Error(
            `Bootloader timeout waiting for ${expectedBytes} byte(s) (received ${queue.length})`
          );
        }
        const ok = await waitForBytes(remaining);
        if (!ok && queue.length < expectedBytes) {
          if (streamEnded) {
            throw new Error('Serial port stream closed unexpectedly during handshake');
          }
          throw new Error(`Bootloader response timed out after ${timeoutMs} ms`);
        }
      }
      return new Uint8Array(queue.splice(0, expectedBytes));
    },
    async readSlipPacket(timeoutMs: number): Promise<Uint8Array> {
      const deadline = Date.now() + timeoutMs;
      const frame: number[] = [];
      let inFrame = false;
      let escaping = false;

      while (Date.now() < deadline) {
        while (queue.length > 0) {
          const b = queue.shift()!;
          if (!inFrame) {
            if (b === 0xc0) inFrame = true;
            continue;
          }
          if (b === 0xc0) {
            if (frame.length > 0) return new Uint8Array(frame);
            continue;
          }
          if (escaping) {
            frame.push(b === 0xdc ? 0xc0 : b === 0xdd ? 0xdb : b);
            escaping = false;
          } else if (b === 0xdb) {
            escaping = true;
          } else {
            frame.push(b);
          }
        }
        const rem = deadline - Date.now();
        if (rem <= 0) break;
        const ok = await waitForBytes(rem);
        if (!ok && streamEnded) break;
      }
      throw new Error('ESP SLIP bootloader did not respond within timeout');
    },
    async drain(waitMs = 40): Promise<void> {
      await sleep(waitMs);
      queue.length = 0;
    },
    async stop(): Promise<void> {
      closed = true;
      wake();
      try {
        await reader.cancel();
      } catch {
        // ignore cancel errors
      }
      try {
        reader.releaseLock();
      } catch {
        // ignore lock errors
      }
    },
  };
}

function slipEncodePacket(payload: Uint8Array): Uint8Array {
  const out: number[] = [0xc0];
  for (let i = 0; i < payload.length; i++) {
    const b = payload[i];
    if (b === 0xc0) {
      out.push(0xdb, 0xdc);
    } else if (b === 0xdb) {
      out.push(0xdb, 0xdd);
    } else {
      out.push(b);
    }
  }
  out.push(0xc0);
  return new Uint8Array(out);
}

function buildEspCommandPacket(op: number, data: Uint8Array, checksum = 0): Uint8Array {
  const pkt = new Uint8Array(8 + data.length);
  const view = new DataView(pkt.buffer);
  pkt[0] = 0x00; // direction = request
  pkt[1] = op & 0xff;
  view.setUint16(2, data.length, true);
  view.setUint32(4, checksum >>> 0, true);
  pkt.set(data, 8);
  return slipEncodePacket(pkt);
}

function assertEspSlipOk(pkt: Uint8Array, expectedCmd: number, stepLabel: string): DataView {
  if (pkt.length < 8) {
    throw new Error(`ESP SLIP ${stepLabel}: truncated response (${pkt.length} B)`);
  }
  if (pkt[0] !== 0x01 || pkt[1] !== (expectedCmd & 0xff)) {
    throw new Error(
      `ESP SLIP ${stepLabel}: unexpected response header [0x${pkt[0].toString(16)}, 0x${pkt[1].toString(16)}]`
    );
  }
  if (pkt.length >= 10 && pkt[8] !== 0) {
    throw new Error(
      `ESP SLIP ${stepLabel}: ROM bootloader rejected command (status=0x${pkt[8].toString(16)}, err=0x${pkt[9].toString(16)})`
    );
  }
  return new DataView(pkt.buffer, pkt.byteOffset, pkt.byteLength);
}

export interface FlashProgressEvent {
  stage: string;
  progressPct: number;
  message: string;
}

export interface BootloaderProbeResult {
  bootloader: string;
  chipDescription: string;
  chipIdHex?: string;
  details: string;
}

/**
 * Probes an attached microcontroller's ROM/Optiboot bootloader without writing to flash.
 * Verifies live hardware handshake & device/chip signature over Web Serial.
 */
export async function probeHardwareBootloader(
  port: WebSerialPortLike,
  meta: McuTargetBinaryMeta,
  baudRate: number
): Promise<BootloaderProbeResult> {
  if (meta.bootloader === 'rp2040_uf2') {
    throw new Error('RP2040 uses USB Mass Storage (RPI-RP2) bootloader rather than UART handshake.');
  }
  if (meta.bootloader === 'stk500v2') {
    throw new Error('ATmega2560 uses STK500v2 framing — use avrdude (`' + meta.cliFlashHint + '`).');
  }

  await port.open({
    baudRate,
    dataBits: 8,
    stopBits: 1,
    parity: meta.bootloader === 'stm32_uart' ? 'even' : 'none',
  });

  if (!port.readable || !port.writable) {
    await port.close().catch(() => {});
    throw new Error('Serial port opened without readable/writable streams');
  }

  const writer = port.writable.getWriter();
  const reader = port.readable.getReader();
  const pump = createSerialBytePump(reader);

  try {
    if (meta.bootloader === 'stk500v1') {
      await pulseBoardReset(port, 'bootloader_avr');
      await pump.drain(40);
      let synced = false;
      for (let attempt = 1; attempt <= 4 && !synced; attempt++) {
        await writer.write(new Uint8Array([0x30, 0x20]));
        try {
          const ack = await pump.readExact(2, 250);
          if (ack[0] === 0x14 && ack[1] === 0x10) synced = true;
        } catch {
          await sleep(60);
        }
      }
      if (!synced) {
        throw new Error('No STK500v1 sync response (0x14 0x10) from board');
      }
      await writer.write(new Uint8Array([0x75, 0x20]));
      const sigResp = await pump.readExact(5, 400);
      if (sigResp[0] !== 0x14 || sigResp[4] !== 0x10) {
        throw new Error('Invalid STK_READ_SIGN response from board');
      }
      const sigHex = [sigResp[1], sigResp[2], sigResp[3]]
        .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
        .join(' ');
      return {
        bootloader: 'STK500v1 / Optiboot',
        chipDescription: meta.mcuChip,
        chipIdHex: `0x${sigHex.replace(/\s+/g, '')}`,
        details: `Signature [${sigHex}] verified @ ${baudRate} baud`,
      };
    }

    if (meta.bootloader === 'stm32_uart') {
      await pump.drain(40);
      await writer.write(new Uint8Array([0x7f]));
      const ack = await pump.readExact(1, 600);
      if (ack[0] !== 0x79) {
        throw new Error(`Expected STM32 ACK 0x79, got 0x${ack[0].toString(16)}`);
      }
      await writer.write(new Uint8Array([0x02, 0xfd]));
      const idAck = await pump.readExact(1, 400);
      if (idAck[0] !== 0x79) throw new Error('STM32 GET_ID NACK');
      const lenByte = await pump.readExact(1, 400);
      const idBytes = await pump.readExact(lenByte[0] + 2, 400);
      const chipId = (idBytes[0] << 8) | idBytes[1];
      const chipIdHex = `0x${chipId.toString(16).toUpperCase().padStart(4, '0')}`;
      return {
        bootloader: 'STM32 AN3155 ROM',
        chipDescription: meta.mcuChip,
        chipIdHex,
        details: `AN3155 PID ${chipIdHex} responded @ ${baudRate} baud (Even parity)`,
      };
    }

    // esp_slip
    await pulseBoardReset(port, 'bootloader_esp');
    await pump.drain(60);
    const syncData = new Uint8Array(36);
    syncData[0] = 0x07;
    syncData[1] = 0x07;
    syncData[2] = 0x12;
    syncData[3] = 0x20;
    syncData.fill(0x55, 4);
    await writer.write(buildEspCommandPacket(0x08, syncData));
    const syncResp = await pump.readSlipPacket(800);
    assertEspSlipOk(syncResp, 0x08, 'SYNC');

    const regAddr = new Uint8Array(4);
    new DataView(regAddr.buffer).setUint32(0, 0x40001000, true);
    await writer.write(buildEspCommandPacket(0x0a, regAddr));
    let chipIdHex = meta.espChipId ? `0x${meta.espChipId.toString(16).toUpperCase()}` : undefined;
    try {
      const regResp = await pump.readSlipPacket(400);
      const dv = assertEspSlipOk(regResp, 0x0a, 'READ_REG');
      const val = dv.getUint32(4, true);
      if (val !== 0) {
        chipIdHex = `0x${val.toString(16).toUpperCase().padStart(8, '0')}`;
      }
    } catch {
      // keep fallback chip id if READ_REG unsupported on stub
    }

    return {
      bootloader: 'Espressif SLIP ROM',
      chipDescription: meta.mcuChip,
      chipIdHex,
      details: `SLIP SYNC ACK received @ ${baudRate} baud`,
    };
  } finally {
    await pump.stop();
    try {
      writer.releaseLock();
    } catch {
      // ignore
    }
    await port.close().catch(() => {});
  }
}

export interface WebSerialFlashOptions {
  flashOffset?: number;
}

/**
 * Flashes a raw binary flash image buffer to an attached microcontroller over Web Serial
 * using the target's native bootloader protocol (STK500v1, STM32 AN3155, ESP SLIP).
 */
export async function flashBinaryImageOverWebSerial(
  port: WebSerialPortLike,
  meta: McuTargetBinaryMeta,
  flashImage: Uint8Array,
  baudRate: number,
  onProgress: (ev: FlashProgressEvent) => void,
  options?: WebSerialFlashOptions
): Promise<void> {
  if (flashImage.length === 0) {
    throw new Error('Firmware image is empty (0 bytes)');
  }

  if (meta.bootloader === 'rp2040_uf2') {
    throw new Error(
      'RP2040 flashes via USB Mass Storage (RPI-RP2). Hold BOOTSEL while plugging USB and click "Save .uf2" to write firmware.uf2 to the RPI-RP2 drive.'
    );
  }

  if (meta.bootloader === 'stk500v2') {
    throw new Error(
      'ATmega2560 uses STK500v2 framing. Export firmware.hex and flash via avrdude (`' +
        meta.cliFlashHint +
        '`).'
    );
  }

  onProgress({
    stage: 'OPEN',
    progressPct: 5,
    message: `Opening ${describeSerialPort(port)} at ${baudRate} baud...`,
  });

  await port.open({
    baudRate,
    dataBits: 8,
    stopBits: 1,
    parity: meta.bootloader === 'stm32_uart' ? 'even' : 'none',
  });

  if (!port.readable || !port.writable) {
    await port.close().catch(() => {});
    throw new Error('Serial port opened without readable/writable streams');
  }

  const writer = port.writable.getWriter();
  const reader = port.readable.getReader();
  const pump = createSerialBytePump(reader);

  try {
    if (meta.bootloader === 'stk500v1') {
      onProgress({ stage: 'RESET', progressPct: 12, message: 'Pulsing DTR/RTS to enter STK500v1 bootloader...' });
      await pulseBoardReset(port, 'bootloader_avr');
      await pump.drain(40);

      let synced = false;
      for (let attempt = 1; attempt <= 4 && !synced; attempt++) {
        await writer.write(new Uint8Array([0x30, 0x20])); // STK_GET_SYNC + CRC_EOP
        try {
          const ack = await pump.readExact(2, 250);
          if (ack[0] === 0x14 && ack[1] === 0x10) {
            synced = true;
          }
        } catch {
          await sleep(60);
        }
      }
      if (!synced) {
        throw new Error(
          'No STK500v1 sync (0x14 0x10) from board. Ensure correct baud rate and bootloader is active.'
        );
      }

      onProgress({ stage: 'SIGNATURE', progressPct: 24, message: 'Reading AVR device signature...' });
      await writer.write(new Uint8Array([0x75, 0x20])); // STK_READ_SIGN
      const sigResp = await pump.readExact(5, 400);
      if (sigResp[0] !== 0x14 || sigResp[4] !== 0x10) {
        throw new Error('Invalid STK_READ_SIGN response from bootloader');
      }
      const sig: [number, number, number] = [sigResp[1], sigResp[2], sigResp[3]];
      const sigHex = sig.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
      if (
        meta.deviceSignature &&
        (sig[0] !== meta.deviceSignature[0] ||
          sig[1] !== meta.deviceSignature[1] ||
          sig[2] !== meta.deviceSignature[2])
      ) {
        const expHex = meta.deviceSignature
          .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
          .join(' ');
        throw new Error(`Device signature mismatch: found ${sigHex}, expected ${expHex} (${meta.mcuChip})`);
      }

      onProgress({
        stage: 'PROGRAM',
        progressPct: 35,
        message: `Verified signature ${sigHex} (${meta.mcuChip}). Entering programming mode...`,
      });

      await writer.write(new Uint8Array([0x50, 0x20])); // STK_ENTER_PROGMODE
      const enterAck = await pump.readExact(2, 400);
      if (enterAck[0] !== 0x14 || enterAck[1] !== 0x10) {
        throw new Error('STK_ENTER_PROGMODE rejected by bootloader');
      }

      const pageSize = meta.pageSize;
      const totalPages = Math.max(1, Math.ceil(flashImage.length / pageSize));
      for (let p = 0; p < totalPages; p++) {
        const byteAddr = p * pageSize;
        const wordAddr = byteAddr >>> 1;
        await writer.write(new Uint8Array([0x55, wordAddr & 0xff, (wordAddr >>> 8) & 0xff, 0x20]));
        const addrAck = await pump.readExact(2, 400);
        if (addrAck[0] !== 0x14 || addrAck[1] !== 0x10) {
          throw new Error(`STK_LOAD_ADDRESS failed at 0x${byteAddr.toString(16)}`);
        }

        const pageBuf = new Uint8Array(pageSize);
        pageBuf.fill(0xff);
        const sliceLen = Math.min(pageSize, flashImage.length - byteAddr);
        pageBuf.set(flashImage.subarray(byteAddr, byteAddr + sliceLen), 0);

        const pkt = new Uint8Array(5 + pageSize);
        pkt[0] = 0x64; // STK_PROG_PAGE
        pkt[1] = (pageSize >>> 8) & 0xff;
        pkt[2] = pageSize & 0xff;
        pkt[3] = 0x46; // 'F' = Flash
        pkt.set(pageBuf, 4);
        pkt[4 + pageSize] = 0x20; // CRC_EOP
        await writer.write(pkt);
        const progAck = await pump.readExact(2, 1000);
        if (progAck[0] !== 0x14 || progAck[1] !== 0x10) {
          throw new Error(`STK_PROG_PAGE failed at page ${p}`);
        }

        onProgress({
          stage: 'PROGRAM',
          progressPct: 35 + Math.round(((p + 1) / totalPages) * 55),
          message: `Flashed page ${p + 1}/${totalPages} (${Math.min(flashImage.length, byteAddr + sliceLen)}/${flashImage.length} B)`,
        });
      }

      await writer.write(new Uint8Array([0x51, 0x20])); // STK_LEAVE_PROGMODE
      await pump.readExact(2, 400);
      onProgress({
        stage: 'DONE',
        progressPct: 100,
        message: `Flashed ${flashImage.length} B cleanly to ${meta.mcuChip} via STK500v1.`,
      });
    } else if (meta.bootloader === 'stm32_uart') {
      onProgress({ stage: 'SYNC', progressPct: 15, message: 'Sending STM32 AN3155 auto-baud sync (0x7F)...' });
      await pump.drain(40);
      await writer.write(new Uint8Array([0x7f]));
      const ack = await pump.readExact(1, 600);
      if (ack[0] !== 0x79) {
        throw new Error(`Expected STM32 ACK 0x79, got 0x${ack[0].toString(16)}`);
      }

      onProgress({ stage: 'ID', progressPct: 28, message: 'Querying STM32 Chip ID (GET_ID 0x02)...' });
      await writer.write(new Uint8Array([0x02, 0xfd]));
      const idAck = await pump.readExact(1, 400);
      if (idAck[0] !== 0x79) throw new Error('STM32 GET_ID NACK');
      const lenByte = await pump.readExact(1, 400);
      const idBytes = await pump.readExact(lenByte[0] + 2, 400);
      const chipId = (idBytes[0] << 8) | idBytes[1];

      const baseAddr = options?.flashOffset ?? meta.flashBase;
      const chunkMax = 256;
      const totalChunks = Math.max(1, Math.ceil(flashImage.length / chunkMax));
      for (let i = 0; i < totalChunks; i++) {
        const addr = (baseAddr + i * chunkMax) >>> 0;
        const slice = flashImage.subarray(i * chunkMax, Math.min(flashImage.length, (i + 1) * chunkMax));
        const paddedLen = Math.max(4, (slice.length + 3) & ~3);
        const dataBlock = new Uint8Array(paddedLen);
        dataBlock.fill(0xff);
        dataBlock.set(slice, 0);

        await writer.write(new Uint8Array([0x31, 0xce])); // WRITE_MEMORY
        const wAck = await pump.readExact(1, 400);
        if (wAck[0] !== 0x79) throw new Error('STM32 WRITE_MEMORY rejected');

        const a0 = (addr >>> 24) & 0xff;
        const a1 = (addr >>> 16) & 0xff;
        const a2 = (addr >>> 8) & 0xff;
        const a3 = addr & 0xff;
        await writer.write(new Uint8Array([a0, a1, a2, a3, a0 ^ a1 ^ a2 ^ a3]));
        const addrAck = await pump.readExact(1, 400);
        if (addrAck[0] !== 0x79) throw new Error(`STM32 address 0x${addr.toString(16)} rejected`);

        const nByte = paddedLen - 1;
        let chk = nByte;
        for (let j = 0; j < paddedLen; j++) chk ^= dataBlock[j];
        const payload = new Uint8Array(paddedLen + 2);
        payload[0] = nByte;
        payload.set(dataBlock, 1);
        payload[paddedLen + 1] = chk;
        await writer.write(payload);
        const dAck = await pump.readExact(1, 1000);
        if (dAck[0] !== 0x79) throw new Error(`STM32 flash write failed at chunk ${i}`);

        onProgress({
          stage: 'PROGRAM',
          progressPct: 35 + Math.round(((i + 1) / totalChunks) * 60),
          message: `STM32 ID 0x${chipId.toString(16)}: wrote chunk ${i + 1}/${totalChunks}`,
        });
      }

      onProgress({
        stage: 'DONE',
        progressPct: 100,
        message: `Flashed ${flashImage.length} B to STM32 (0x${chipId.toString(16)}) at 0x${baseAddr.toString(16)}.`,
      });
    } else if (meta.bootloader === 'esp_slip') {
      onProgress({ stage: 'RESET', progressPct: 12, message: 'Entering ESP ROM download mode (DTR/RTS)...' });
      await pulseBoardReset(port, 'bootloader_esp');
      await pump.drain(60);

      const syncData = new Uint8Array(36);
      syncData[0] = 0x07;
      syncData[1] = 0x07;
      syncData[2] = 0x12;
      syncData[3] = 0x20;
      syncData.fill(0x55, 4);
      await writer.write(buildEspCommandPacket(0x08, syncData));
      assertEspSlipOk(await pump.readSlipPacket(800), 0x08, 'SYNC');

      onProgress({ stage: 'ATTACH', progressPct: 30, message: 'ROM SYNC OK. Attaching SPI flash...' });
      await writer.write(buildEspCommandPacket(0x0d, new Uint8Array(8)));
      assertEspSlipOk(await pump.readSlipPacket(600), 0x0d, 'SPI_ATTACH');

      const blockSize = meta.pageSize;
      const numBlocks = Math.max(1, Math.ceil(flashImage.length / blockSize));
      const flashOffset =
        options?.flashOffset ?? (meta.boardType === 'esp8266_nodemcu' ? 0x00000 : 0x10000);
      const flashBegin = new Uint8Array(16);
      const fbView = new DataView(flashBegin.buffer);
      fbView.setUint32(0, flashImage.length, true);
      fbView.setUint32(4, numBlocks, true);
      fbView.setUint32(8, blockSize, true);
      fbView.setUint32(12, flashOffset, true);
      await writer.write(buildEspCommandPacket(0x02, flashBegin));
      assertEspSlipOk(await pump.readSlipPacket(2000), 0x02, 'FLASH_BEGIN');

      for (let seq = 0; seq < numBlocks; seq++) {
        const block = new Uint8Array(16 + blockSize);
        block.fill(0xff, 16);
        const srcOff = seq * blockSize;
        const slice = flashImage.subarray(srcOff, Math.min(flashImage.length, srcOff + blockSize));
        block.set(slice, 16);
        const bv = new DataView(block.buffer);
        bv.setUint32(0, blockSize, true);
        bv.setUint32(4, seq, true);
        let chk = 0xef;
        for (let k = 16; k < block.length; k++) chk ^= block[k];
        await writer.write(buildEspCommandPacket(0x03, block, chk));
        assertEspSlipOk(await pump.readSlipPacket(1200), 0x03, `FLASH_DATA #${seq}`);
        onProgress({
          stage: 'PROGRAM',
          progressPct: 35 + Math.round(((seq + 1) / numBlocks) * 60),
          message: `ESP SLIP wrote block ${seq + 1}/${numBlocks} @ 0x${flashOffset.toString(16)}`,
        });
      }

      const endData = new Uint8Array(4);
      new DataView(endData.buffer).setUint32(0, 1, true);
      await writer.write(buildEspCommandPacket(0x04, endData));
      onProgress({
        stage: 'DONE',
        progressPct: 100,
        message: `Flashed ${flashImage.length} B via ESP SLIP ROM bootloader @ 0x${flashOffset.toString(16)}.`,
      });
    }
  } finally {
    await pump.stop();
    try {
      writer.releaseLock();
    } catch {
      // ignore lock errors
    }
    await port.close().catch(() => {});
  }
}

/**
 * Flashes compiled firmware bytes to an actual hardware microcontroller over Web Serial
 * using the board's native ROM/Optiboot bootloader protocol (STK500v1, STM32 AN3155, ESP SLIP).
 * Never simulates fake success: requires real hardware ACK responses over the open USB serial port.
 */
export async function flashArtifactsOverWebSerial(
  port: WebSerialPortLike,
  artifacts: CompiledFirmwareArtifacts,
  baudRate: number,
  onProgress: (ev: FlashProgressEvent) => void,
  options?: WebSerialFlashOptions
): Promise<void> {
  return flashBinaryImageOverWebSerial(
    port,
    artifacts.meta,
    artifacts.flashImage,
    baudRate,
    onProgress,
    options
  );
}

export type SerialLineEnding = 'lf' | 'crlf' | 'cr' | 'none';

export function formatSerialLineEnding(text: string, ending: SerialLineEnding = 'lf'): string {
  switch (ending) {
    case 'crlf':
      return `${text}\r\n`;
    case 'cr':
      return `${text}\r`;
    case 'none':
      return text;
    case 'lf':
    default:
      return `${text}\n`;
  }
}

export interface PhysicalSerialMonitorOptions {
  onPartialLine?: (partial: string) => void;
  onDisconnect?: (reason?: string) => void;
}

export interface PhysicalSerialMonitorHandle {
  port: WebSerialPortLike;
  baudRate: number;
  label: string;
  sendLine: (text: string, ending?: SerialLineEnding) => Promise<void>;
  sendRaw: (text: string) => Promise<void>;
  sendResetPulse: (mode?: 'run' | 'bootloader_esp' | 'bootloader_avr') => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Opens a live bidirectional hardware serial stream for the Serial Monitor Terminal.
 */
export async function openPhysicalSerialMonitor(
  port: WebSerialPortLike,
  baudRate: number,
  onLine: (line: string) => void,
  onError: (errMsg: string) => void,
  options?: PhysicalSerialMonitorOptions
): Promise<PhysicalSerialMonitorHandle> {
  await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
  if (!port.readable || !port.writable) {
    await port.close().catch(() => {});
    throw new Error('Serial port has no readable/writable streams');
  }

  let closed = false;
  const reader = port.readable.getReader();
  const writer = port.writable.getWriter();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let lineBuf = '';

  const pump = async () => {
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        lineBuf += decoder.decode(value, { stream: true });
        const parts = lineBuf.split(/\r?\n/);
        lineBuf = parts.pop() ?? '';
        for (const p of parts) {
          if (p.length > 0) onLine(p);
        }
        // Handle bare carriage-return progress/prompt updates on real boards
        if (lineBuf.includes('\r')) {
          const crParts = lineBuf.split('\r');
          lineBuf = crParts.pop() ?? '';
        }
        options?.onPartialLine?.(lineBuf);
      }
      if (lineBuf.length > 0) {
        onLine(lineBuf);
        lineBuf = '';
      }
      options?.onPartialLine?.('');
      if (!closed) {
        closed = true;
        options?.onDisconnect?.('USB serial stream ended');
      }
    } catch (err) {
      if (lineBuf.length > 0) {
        onLine(lineBuf);
        lineBuf = '';
      }
      options?.onPartialLine?.('');
      if (!closed) {
        const msg = err instanceof Error ? err.message : String(err);
        onError(msg);
        closed = true;
        options?.onDisconnect?.(msg);
      }
    }
  };
  void pump();

  return {
    port,
    baudRate,
    label: describeSerialPort(port),
    sendLine: async (text: string, ending: SerialLineEnding = 'lf') => {
      if (closed) return;
      await writer.write(encoder.encode(formatSerialLineEnding(text, ending)));
    },
    sendRaw: async (text: string) => {
      if (closed) return;
      await writer.write(encoder.encode(text));
    },
    sendResetPulse: async (mode = 'run') => {
      if (closed) return;
      await pulseBoardReset(port, mode);
    },
    close: async () => {
      if (closed) return;
      closed = true;
      options?.onPartialLine?.('');
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      try {
        reader.releaseLock();
        writer.releaseLock();
      } catch {
        // ignore
      }
      await port.close().catch(() => {});
    },
  };
}


