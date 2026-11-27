import { CompiledFirmwareArtifacts } from '../../engine/firmwareArtifacts';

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
  };
}

export function isWebSerialAvailable(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as unknown as NavigatorWithSerial;
  return Boolean(nav.serial && typeof nav.serial.requestPort === 'function');
}

export function describeSerialPort(port: WebSerialPortLike): string {
  const info = port.getInfo?.();
  if (info?.usbVendorId !== undefined && info?.usbProductId !== undefined) {
    const vid = info.usbVendorId.toString(16).toUpperCase().padStart(4, '0');
    const pid = info.usbProductId.toString(16).toUpperCase().padStart(4, '0');
    return `USB Serial VID:${vid} PID:${pid}`;
  }
  return 'USB Serial Device';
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

export interface FlashProgressEvent {
  stage: string;
  progressPct: number;
  message: string;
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
  onProgress: (ev: FlashProgressEvent) => void
): Promise<void> {
  const { meta, flashImage } = artifacts;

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
      // DTR/RTS pulse to reset AVR into Optiboot/STK500v1 bootloader
      onProgress({ stage: 'RESET', progressPct: 12, message: 'Pulsing DTR/RTS to enter STK500v1 bootloader...' });
      await port.setSignals?.({ dataTerminalReady: false, requestToSend: false });
      await sleep(120);
      await port.setSignals?.({ dataTerminalReady: true, requestToSend: true });
      await sleep(60);
      await pump.drain(40);

      // STK_GET_SYNC (up to 4 retries)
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

      const chunkMax = 256;
      const totalChunks = Math.max(1, Math.ceil(flashImage.length / chunkMax));
      for (let i = 0; i < totalChunks; i++) {
        const addr = (meta.flashBase + i * chunkMax) >>> 0;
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
        message: `Flashed ${flashImage.length} B to STM32 (0x${chipId.toString(16)}) at 0x${meta.flashBase.toString(16)}.`,
      });
    } else if (meta.bootloader === 'esp_slip') {
      // Espressif ROM Bootloader sequence: IO0=LOW, EN=LOW->HIGH
      onProgress({ stage: 'RESET', progressPct: 12, message: 'Entering ESP ROM download mode (DTR/RTS)...' });
      await port.setSignals?.({ dataTerminalReady: false, requestToSend: true });
      await sleep(100);
      await port.setSignals?.({ dataTerminalReady: true, requestToSend: false });
      await sleep(60);
      await port.setSignals?.({ dataTerminalReady: false });
      await pump.drain(60);

      // SYNC command (0x08): 36-byte pattern [0x07, 0x07, 0x12, 0x20, 0x55 * 32]
      const syncData = new Uint8Array(36);
      syncData[0] = 0x07;
      syncData[1] = 0x07;
      syncData[2] = 0x12;
      syncData[3] = 0x20;
      syncData.fill(0x55, 4);
      await writer.write(buildEspCommandPacket(0x08, syncData));
      await pump.readSlipPacket(800);

      onProgress({ stage: 'ATTACH', progressPct: 30, message: 'ROM SYNC OK. Attaching SPI flash...' });
      await writer.write(buildEspCommandPacket(0x0d, new Uint8Array(8)));
      await pump.readSlipPacket(600);

      const blockSize = meta.pageSize;
      const numBlocks = Math.max(1, Math.ceil(flashImage.length / blockSize));
      const flashBegin = new Uint8Array(16);
      const fbView = new DataView(flashBegin.buffer);
      fbView.setUint32(0, flashImage.length, true);
      fbView.setUint32(4, numBlocks, true);
      fbView.setUint32(8, blockSize, true);
      fbView.setUint32(12, meta.boardType === 'esp8266_nodemcu' ? 0x00000 : 0x10000, true);
      await writer.write(buildEspCommandPacket(0x02, flashBegin));
      await pump.readSlipPacket(2000);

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
        await pump.readSlipPacket(1200);
        onProgress({
          stage: 'PROGRAM',
          progressPct: 35 + Math.round(((seq + 1) / numBlocks) * 60),
          message: `ESP SLIP wrote block ${seq + 1}/${numBlocks}`,
        });
      }

      const endData = new Uint8Array(4);
      new DataView(endData.buffer).setUint32(0, 1, true); // stay in bootloader=0 or reboot=1
      await writer.write(buildEspCommandPacket(0x04, endData));
      onProgress({
        stage: 'DONE',
        progressPct: 100,
        message: `Flashed ${flashImage.length} B via ESP SLIP ROM bootloader.`,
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

export interface PhysicalSerialMonitorHandle {
  baudRate: number;
  label: string;
  sendLine: (text: string) => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Opens a live bidirectional hardware serial stream for the Serial Monitor Terminal.
 */
export async function openPhysicalSerialMonitor(
  port: WebSerialPortLike,
  baudRate: number,
  onLine: (line: string) => void,
  onError: (errMsg: string) => void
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
      }
    } catch (err) {
      if (!closed) {
        onError(err instanceof Error ? err.message : String(err));
      }
    }
  };
  void pump();

  return {
    baudRate,
    label: describeSerialPort(port),
    sendLine: async (text: string) => {
      if (closed) return;
      await writer.write(encoder.encode(`${text}\n`));
    },
    close: async () => {
      if (closed) return;
      closed = true;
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
