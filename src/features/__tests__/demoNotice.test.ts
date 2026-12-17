import { makeDemoTransaction } from '../tapdemo/engine';
import { useTapDemo } from '../tapdemo/store';

// jest hoists this above the imports.
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

describe('Tap to Pay demo notice', () => {
  it('starts unacknowledged and stays acknowledged once dismissed', () => {
    expect(useTapDemo.getState().noticeSeen).toBe(false);
    useTapDemo.getState().ackNotice();
    expect(useTapDemo.getState().noticeSeen).toBe(true);
  });

  it('clearing demo history keeps the acknowledgement and still marks demo records', () => {
    const tx = makeDemoTransaction('500', 'APPROVED', { branchName: null, cashierName: null, merchantName: null, location: null, phone: null });
    useTapDemo.getState().add(tx);
    expect(useTapDemo.getState().items[0]?.reference).toMatch(/^DEMO-/);
    useTapDemo.getState().clear();
    expect(useTapDemo.getState().items).toHaveLength(0);
    expect(useTapDemo.getState().noticeSeen).toBe(true);
  });
});
