// The AVR analog comparator (ACSR): ACO follows the inputs, edges per ACIS1:0 set ACI and raise the ANA_COMP
// interrupt when ACIE is set. ATTinyCore's Serial on the ATtiny85 uses it to catch start bits on AIN1.
import type { CPU } from 'avr8js';

const ACD = 0x80;
const ACBG = 0x40;
const ACO = 0x20;
const ACI = 0x10;
const ACIE = 0x08;

export class AvrComparator {
  private aco = false;
  private readonly irq;

  /** `output(bandgap)` gives ACO: V+ (AIN0, or 1.1 V with ACBG) above V− (AIN1). */
  constructor(
    private readonly cpu: CPU,
    private readonly acsr: number,
    vector: number,
    private readonly output: (bandgap: boolean) => boolean,
  ) {
    this.irq = { address: vector, flagRegister: acsr, flagMask: ACI, enableRegister: acsr, enableMask: ACIE };
    cpu.readHooks[acsr] = () => (cpu.data[acsr] & ~ACO) | (this.aco ? ACO : 0);
    cpu.writeHooks[acsr] = (v) => {
      // ACI clears by writing 1; ACO is read-only.
      const flag = cpu.data[acsr] & ACI & ~v;
      cpu.data[acsr] = (v & ~(ACI | ACO)) | flag;
      if (flag && v & ACIE) cpu.queueInterrupt(this.irq);
      else cpu.clearInterrupt(this.irq, false);
      this.update();
      return true;
    };
  }

  /** Re-evaluates the inputs (call when a comparator pin changes). */
  update() {
    const d = this.cpu.data[this.acsr];
    if (d & ACD) return;
    const aco = this.output((d & ACBG) !== 0);
    if (aco === this.aco) return;
    this.aco = aco;
    const mode = d & 3;
    if (mode === 0 || (mode === 2 && !aco) || (mode === 3 && aco)) {
      this.cpu.data[this.acsr] |= ACI;
      if (d & ACIE) this.cpu.queueInterrupt(this.irq);
    }
  }
}
