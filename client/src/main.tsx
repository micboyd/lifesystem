import './index.css'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { DataSyncProvider } from './context/DataSyncContext'
import { CalendarsProvider } from './context/CalendarsContext'
import { ToastProvider } from './context/ToastContext'
import { UndoDeleteProvider } from './context/UndoDeleteContext'

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <BrowserRouter>
            <AuthProvider>
                <DataSyncProvider>
                    <CalendarsProvider>
                        <ToastProvider>
                            <UndoDeleteProvider>
                                <App />
                            </UndoDeleteProvider>
                        </ToastProvider>
                    </CalendarsProvider>
                </DataSyncProvider>
            </AuthProvider>
        </BrowserRouter>
    </React.StrictMode>
)
