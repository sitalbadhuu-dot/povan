import * as React from 'react/jsx-dev-runtime';
import { inLanguage } from './jsx-runtime';

export const Fragment = React.Fragment;
type Dev = typeof import('react/jsx-dev-runtime') & { jsxDEV: (...args: unknown[]) => unknown };
export const jsxDEV = (type: never, props: never, ...rest: unknown[]) => (React as Dev).jsxDEV(type, inLanguage(type, props), ...rest);
