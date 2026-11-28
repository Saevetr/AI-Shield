
import {
  NativeModule,
  requireOptionalNativeModule,
} from 'expo';

export type CallerIDStatus =
  | 'enabled'
  | 'disabled'
  | 'unknown';

export interface CallerListInfo {
  total: number;
  updatedAt: string;
}

declare class CallerIDModule extends NativeModule<{}> {
  getStatus(): Promise<CallerIDStatus>;

  checkAppGroup(): Promise<boolean>;

  saveCallerList(json: string): Promise<CallerListInfo>;

  getListInfo(): Promise<CallerListInfo>;

  reloadExtension(): Promise<boolean>;
}

export default requireOptionalNativeModule<CallerIDModule>(
  'CallerID'
);
