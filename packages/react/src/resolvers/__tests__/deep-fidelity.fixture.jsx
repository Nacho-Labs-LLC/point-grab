import React, { memo, forwardRef, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initPointGrabReact, getPointGrabApi, resolveComponent, resolveSource } from '../../../dist/index.js';

// Genuine React component boundaries: no DOM/Fiber metadata is injected by the test.
function Leaf() {
  return <button id="deep-target" className="authored r-filtered">Deep Ω 😀</button>;
}
const Forwarded = forwardRef(function Forwarded(_props, _ref) { return <Leaf />; });
const MemoBoundary = memo(function MemoBoundary() { return <Forwarded />; });
function Boundary({ children }) { return children; }
function SameNamed({ children }) { return <Boundary>{children}</Boundary>; }
SameNamed.displayName = 'Boundary';
function App() { return <SameNamed><MemoBoundary /></SameNamed>; }
const api = initPointGrabReact({ devOnly: false });
api.showToolbar();
window.deepFixture = { getPointGrabApi, resolveComponent, resolveSource, api };
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
