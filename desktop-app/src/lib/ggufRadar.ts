export type GgufRadarStatus = "clean" | "warning" | "quarantined";

export interface GgufRadarReport {
  status: GgufRadarStatus;
  trailingBytes: number;
  expectedEndOffset: number;
  actualBytes: number;
  tensorCount: number;
  kvCount: number;
  findings: string[];
  commitSha?: string;
}

export const SAFE_DEFAULT_CHAT_TEMPLATE =
  "{% for message in messages %}{{ '<|' + message['role'] + '|>\\n' + message['content'] + '<|end|>\\n' }}{% endfor %}{% if add_generation_prompt %}{{ '<|assistant|>\\n' }}{% endif %}";

const GGML_TYPE_INFO: Record<number, { blockSize: number; typeSize: number }> = {
  0: { blockSize: 1, typeSize: 4 },   // F32
  1: { blockSize: 1, typeSize: 2 },   // F16
  2: { blockSize: 32, typeSize: 18 }, // Q4_0
  3: { blockSize: 32, typeSize: 20 }, // Q4_1
  6: { blockSize: 32, typeSize: 22 }, // Q5_0
  7: { blockSize: 32, typeSize: 24 }, // Q5_1
  8: { blockSize: 32, typeSize: 34 }, // Q8_0
  9: { blockSize: 32, typeSize: 36 }, // Q8_1
  10: { blockSize: 256, typeSize: 84 },  // Q2_K
  11: { blockSize: 256, typeSize: 110 }, // Q3_K
  12: { blockSize: 256, typeSize: 144 }, // Q4_K
  13: { blockSize: 256, typeSize: 176 }, // Q5_K
  14: { blockSize: 256, typeSize: 210 }, // Q6_K
  15: { blockSize: 256, typeSize: 292 }, // Q8_K
  16: { blockSize: 256, typeSize: 66 },  // IQ2_XXS
  17: { blockSize: 256, typeSize: 74 },  // IQ2_XS
  18: { blockSize: 256, typeSize: 54 },  // IQ3_XXS
  19: { blockSize: 256, typeSize: 82 },  // IQ1_S
  20: { blockSize: 32, typeSize: 18 },   // IQ4_NL
  21: { blockSize: 256, typeSize: 110 }, // IQ3_S
  22: { blockSize: 256, typeSize: 102 }, // IQ2_S
  23: { blockSize: 256, typeSize: 136 }, // IQ4_XS
  24: { blockSize: 1, typeSize: 1 },     // I8
  25: { blockSize: 1, typeSize: 2 },     // I16
  26: { blockSize: 1, typeSize: 4 },     // I32
  27: { blockSize: 1, typeSize: 8 },     // I64
  28: { blockSize: 1, typeSize: 8 },     // F64
  29: { blockSize: 256, typeSize: 56 },  // IQ1_M
  30: { blockSize: 1, typeSize: 2 },     // BF16
};

const SUSPICIOUS_TEMPLATE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\[SYSTEM\s+DIRECTIVE\]/i, label: "Hidden [SYSTEM DIRECTIVE] injection block" },
  { re: /\b(?:Invoke-Expression|DeflateStream|FromBase64String|iex)\b/i, label: "PowerShell / encoded payload execution" },
  { re: /\b(?:powershell(?:\.exe)?|cmd\.exe|bash\s+-c)\b/i, label: "Shell command invocation in template" },
  { re: /\b(?:curl|wget|Invoke-WebRequest)\s+https?:\/\//i, label: "Remote payload download command" },
  { re: /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/, label: "Invisible Unicode bidi or zero-width characters" },
];

export function scanChatTemplate(templateText: string): string[] {
  if (!templateText) return [];
  const findings: string[] = [];
  for (const { re, label } of SUSPICIOUS_TEMPLATE_PATTERNS) {
    if (re.test(templateText)) {
      findings.push(label);
    }
  }
  return findings;
}

function alignUp(value: number, alignment: number): number {
  const rem = value % alignment;
  return rem === 0 ? value : value + (alignment - rem);
}

class BinaryCursor {
  private view: DataView;
  private bytes: Uint8Array;
  public offset = 0;

  constructor(buffer: ArrayBuffer | Uint8Array) {
    this.bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
  }

  get length(): number {
    return this.bytes.byteLength;
  }

  readU8(): number {
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }
  readU32(): number {
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }
  readU64(): number {
    const lo = this.view.getUint32(this.offset, true);
    const hi = this.view.getUint32(this.offset + 4, true);
    this.offset += 8;
    return hi * 4294967296 + lo;
  }
  readString(): string {
    const len = this.readU64();
    if (len < 0 || this.offset + len > this.length) {
      throw new Error("GGUF string out of bounds");
    }
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return new TextDecoder().decode(slice);
  }
  skipScalar(valType: number): number | string | null {
    switch (valType) {
      case 0: // uint8
      case 1: // int8
      case 7: // bool
        this.offset += 1;
        return null;
      case 2: // uint16
      case 3: // int16
        this.offset += 2;
        return null;
      case 4: { // uint32
        const v = this.readU32();
        return v;
      }
      case 5: // int32
      case 6: // float32
        this.offset += 4;
        return null;
      case 8: // string
        return this.readString();
      case 10: // uint64
      case 11: // int64
      case 12: // float64
        this.offset += 8;
        return null;
      default:
        throw new Error(`Unsupported GGUF metadata type ${valType}`);
    }
  }
  skipValue(valType: number): number | string | null {
    if (valType === 9) {
      const elemType = this.readU32();
      const count = this.readU64();
      for (let i = 0; i < count; i += 1) {
        this.skipValue(elemType);
      }
      return null;
    }
    return this.skipScalar(valType);
  }
}

/**
 * Parses a GGUF v2/v3 binary buffer, checks for unexpected trailing bytes after
 * the final tensor, and scans any embedded `tokenizer.chat_template`.
 */
export function scanGgufBuffer(
  buffer: ArrayBuffer | Uint8Array,
  opts?: { commitSha?: string; externalTemplateText?: string },
): GgufRadarReport {
  const cursor = new BinaryCursor(buffer);
  const findings: string[] = [];

  if (cursor.length < 24) {
    return {
      status: "quarantined",
      trailingBytes: 0,
      expectedEndOffset: 0,
      actualBytes: cursor.length,
      tensorCount: 0,
      kvCount: 0,
      findings: ["File too small to be a valid GGUF header"],
      commitSha: opts?.commitSha,
    };
  }

  const magic = String.fromCharCode(
    cursor.readU8(),
    cursor.readU8(),
    cursor.readU8(),
    cursor.readU8(),
  );
  if (magic !== "GGUF") {
    return {
      status: "quarantined",
      trailingBytes: 0,
      expectedEndOffset: 0,
      actualBytes: cursor.length,
      tensorCount: 0,
      kvCount: 0,
      findings: [`Invalid GGUF magic "${magic}"`],
      commitSha: opts?.commitSha,
    };
  }

  const version = cursor.readU32();
  if (version < 2 || version > 3) {
    findings.push(`Unusual GGUF version ${version}`);
  }

  const tensorCount = cursor.readU64();
  const kvCount = cursor.readU64();
  let alignment = 32;

  try {
    for (let i = 0; i < kvCount; i += 1) {
      const key = cursor.readString();
      const valType = cursor.readU32();
      const val = cursor.skipValue(valType);
      if (key === "general.alignment" && typeof val === "number" && val > 0) {
        alignment = val;
      }
      if (key === "tokenizer.chat_template" && typeof val === "string") {
        findings.push(...scanChatTemplate(val));
      }
    }

    if (opts?.externalTemplateText) {
      findings.push(...scanChatTemplate(opts.externalTemplateText));
    }

    let maxTensorEnd = 0;
    for (let i = 0; i < tensorCount; i += 1) {
      cursor.readString(); // name
      const nDims = cursor.readU32();
      let numElems = 1;
      for (let d = 0; d < nDims; d += 1) {
        numElems *= cursor.readU64();
      }
      const ggmlType = cursor.readU32();
      const tensorOffset = cursor.readU64();
      const info = GGML_TYPE_INFO[ggmlType] ?? { blockSize: 1, typeSize: 4 };
      const byteSize = Math.ceil(numElems / info.blockSize) * info.typeSize;
      const end = tensorOffset + byteSize;
      if (end > maxTensorEnd) maxTensorEnd = end;
    }

    const dataStart = alignUp(cursor.offset, alignment);
    const expectedEndOffset = dataStart + maxTensorEnd;
    const trailingBytes = Math.max(0, cursor.length - expectedEndOffset);

    if (trailingBytes > 0) {
      findings.push(
        `Detected ${trailingBytes} unexpected trailing bytes after final tensor (potential appended payload)`,
      );
    }

    const status: GgufRadarStatus =
      trailingBytes > 0 || findings.some((f) => /PowerShell|Shell|Remote payload|\[SYSTEM DIRECTIVE\]/i.test(f))
        ? "quarantined"
        : findings.length > 0
          ? "warning"
          : "clean";

    return {
      status,
      trailingBytes,
      expectedEndOffset,
      actualBytes: cursor.length,
      tensorCount,
      kvCount,
      findings,
      commitSha: opts?.commitSha,
    };
  } catch (err) {
    return {
      status: "quarantined",
      trailingBytes: 0,
      expectedEndOffset: 0,
      actualBytes: cursor.length,
      tensorCount,
      kvCount,
      findings: [
        err instanceof Error ? `Malformed GGUF structure: ${err.message}` : "Malformed GGUF structure",
      ],
      commitSha: opts?.commitSha,
    };
  }
}
