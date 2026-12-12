'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qaSwarm', {
  init: () => ipcRenderer.invoke('app:init'),
  updateContext: (ctx) => ipcRenderer.invoke('context:update', ctx),
  executeSlashOrChat: (rawText, ctx) => ipcRenderer.invoke('chat:submit', rawText, ctx),
  startSwarm: (ctx) => ipcRenderer.invoke('swarm:start', ctx),
  stopSwarm: () => ipcRenderer.invoke('swarm:stop'),
  sendDecision: (decision) => ipcRenderer.invoke('swarm:decision', decision),
  sendRevision: (feedback) => ipcRenderer.invoke('swarm:revise', feedback),
  newSession: () => ipcRenderer.invoke('session:new'),
  loadSession: (sessionId) => ipcRenderer.invoke('session:load', sessionId),
  deleteSession: (sessionId) => ipcRenderer.invoke('session:delete', sessionId),
  refreshChanges: (repoPath) => ipcRenderer.invoke('changes:refresh', repoPath),
  getChangeDetail: (change) => ipcRenderer.invoke('changes:detail', change),
  openExternalEditor: (change) => ipcRenderer.invoke('editor:open', change),
  readSkill: (skillPath) => ipcRenderer.invoke('skill:read', skillPath),
  pickDirectory: (defaultPath) => ipcRenderer.invoke('dialog:pick-dir', defaultPath),
  pickFile: (defaultPath) => ipcRenderer.invoke('dialog:pick-file', defaultPath),
  quitApp: () => ipcRenderer.invoke('app:quit'),

  onStreamBatch: (callback) => {
    const listener = (_event, batch) => callback(batch);
    ipcRenderer.on('swarm:stream-batch', listener);
    return () => ipcRenderer.removeListener('swarm:stream-batch', listener);
  },
  onStateSync: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('swarm:state-sync', listener);
    return () => ipcRenderer.removeListener('swarm:state-sync', listener);
  },
});
