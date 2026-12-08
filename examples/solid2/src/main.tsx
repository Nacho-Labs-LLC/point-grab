import { render } from '@solidjs/web';
import { onSettled } from 'solid-js';
import { initPointGrabSolid } from '@point-grab/solid';
import App from '../../solid/src/App';

const pointGrab = initPointGrabSolid({ activationMode: 'hold', devOnly: false });
pointGrab.showToolbar();
render(() => <App mountEffect={onSettled} />, document.getElementById('root')!);
