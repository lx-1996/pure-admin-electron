import type { ModbusTCPClient } from "../client/clientClass";

const MAX_WRITE_NUM = 123;

/** 按 FC16 分块写保持寄存器，所有参数下设统一走这里 */
export async function repeatWrite(
  client: ModbusTCPClient,
  dataAddress: number,
  values: number[]
): Promise<void> {
  if (!values.length) throw new Error("没有需要写入的寄存器");
  if (
    values.some(
      value => !Number.isInteger(value) || value < 0 || value > 0xffff
    )
  ) {
    throw new Error("寄存器值必须是 0~65535 的整数");
  }

  let addr = dataAddress;
  let offset = 0;
  while (offset < values.length) {
    const chunk = values.slice(offset, offset + MAX_WRITE_NUM);
    await client.client.writeRegisters(addr, chunk);
    addr += chunk.length;
    offset += chunk.length;
  }
}
