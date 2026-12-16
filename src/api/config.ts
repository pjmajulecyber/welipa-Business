export type ApiMode = 'mock' | 'http';

export const API_MODE: ApiMode = process.env.EXPO_PUBLIC_API_MODE === 'http' ? 'http' : 'mock';
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
export const IS_MOCK = API_MODE === 'mock';
