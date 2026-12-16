import React, { useState } from 'react';
import { Activity, Cpu, ExternalLink, Github, Server } from 'lucide-react';
import type { BackendConnectionConfig } from '../types/its';
import { checkBackendHealth } from '../services/apiClient';

interface HeaderProps {
  backend: BackendConnectionConfig;
  onChangeBackend: (next: BackendConnectionConfig) => void;
}

export const Header: React.FC<HeaderProps> = ({ backend, onChangeBackend }) => {
  const [showApiModal, setShowApiModal] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState<string | null>(null);

  const handleTestConnection = async () => {
    setChecking(true);
    setCheckMsg(null);
    try {
      const res = await checkBackendHealth(backend.baseUrl);
      onChangeBackend({ ...backend, apiStatus: 'connected' });
      setCheckMsg(`Connected (${res.engine} ${res.version})`);
    } catch (err) {
      onChangeBackend({ ...backend, apiStatus: 'unreachable' });
      setCheckMsg(
        err instanceof Error
          ? `${err.message}. Keep Browser ONNX (Nano) enabled until your Python REST server is running.`
          : 'Backend unreachable.'
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <header className="top-header">
      <div className="app-container top-header-inner">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            ITS
          </div>
          <div>
            <h1 className="brand-title">ITS Vision Suite</h1>
            <p className="brand-subtitle">
              Modular Vision-Based Intelligent Transportation System · YOLOE 2026 Ready
            </p>
          </div>
        </div>

        <div className="header-actions">
          <a
            href="https://github.com/alitourani/its-package"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-secondary"
            title="Open alitourani/its-package on GitHub"
          >
            <Github size={14} />
            ITS-Package 0.1
            <ExternalLink size={13} />
          </a>

          <button
            type="button"
            className={`btn btn-sm ${
              backend.mode === 'browser-onnx' ? 'btn-outline' : 'btn-secondary'
            }`}
            onClick={() => setShowApiModal((prev) => !prev)}
          >
            {backend.mode === 'browser-onnx' ? <Cpu size={15} /> : <Server size={15} />}
            {backend.mode === 'browser-onnx'
              ? 'Mode: Browser ONNX (Nano)'
              : `REST API (${backend.apiStatus})`}
          </button>
        </div>
      </div>

      {showApiModal && (
        <div
          style={{
            borderTop: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-subtle)',
            padding: '14px 0',
          }}
        >
          <div
            className="app-container"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              gap: 14,
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div>
                <span className="field-label">Execution Mode</span>
                <div className="segmented-control">
                  <button
                    type="button"
                    className={`segment-btn ${backend.mode === 'browser-onnx' ? 'active' : ''}`}
                    onClick={() => onChangeBackend({ ...backend, mode: 'browser-onnx' })}
                  >
                    Browser ONNX (Nano)
                  </button>
                  <button
                    type="button"
                    className={`segment-btn ${backend.mode === 'api' ? 'active' : ''}`}
                    onClick={() => onChangeBackend({ ...backend, mode: 'api' })}
                  >
                    Python REST API
                  </button>
                </div>
              </div>

              <div style={{ minWidth: 280 }}>
                <label className="field-label" htmlFor="api-base-url">
                  Python Backend Base URL
                </label>
                <input
                  id="api-base-url"
                  type="url"
                  className="text-input"
                  value={backend.baseUrl}
                  onChange={(e) =>
                    onChangeBackend({
                      ...backend,
                      baseUrl: e.target.value,
                      apiStatus: 'idle',
                    })
                  }
                  placeholder="http://localhost:8000"
                />
              </div>

              <button
                type="button"
                className="btn btn-outline"
                onClick={handleTestConnection}
                disabled={checking}
              >
                <Activity size={15} />
                {checking ? 'Checking...' : 'Test /api/v1/health'}
              </button>
            </div>

            {checkMsg && (
              <span
                style={{
                  fontSize: 12.5,
                  color:
                    backend.apiStatus === 'connected'
                      ? 'var(--color-secondary-text)'
                      : 'var(--color-primary-hover)',
                  fontWeight: 500,
                }}
              >
                {checkMsg}
              </span>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
