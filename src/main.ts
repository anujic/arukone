import './ui/styles.css';
import { openIdb } from './storage/idb';
import { browserKv, openSave } from './storage/save';
import { App } from './ui/app';

const save = await openSave(openIdb, browserKv);
new App(document.getElementById('app')!, save);
