// Trial page for the Univer sheet. Nothing here is saved or sent anywhere.
/* global document */
import { createDuaSheet } from './vendor/univer/univer-sheets-1.6.3.mjs';

createDuaSheet(document.getElementById('sheet'));
document.getElementById('loading').remove();
