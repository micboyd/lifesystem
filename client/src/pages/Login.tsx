import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useLocation, Navigate } from 'react-router-dom'
import axios from 'axios'
import { useAuth } from '../context/AuthContext'
import Input from '../components/Input'
import { Eyebrow } from '../components/Blok'
import Alert from '../components/Alert'

export default function Login() {
    const { user, login, loading } = useAuth()
    const navigate = useNavigate()
    const location = useLocation()
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [submitting, setSubmitting] = useState(false)

    // Already signed in — bounce to where they were headed (or home).
    if (user) {
        const from = (location.state as { from?: string } | null)?.from ?? '/'
        return <Navigate to={from} replace />
    }

    async function handleSubmit(e: FormEvent) {
        e.preventDefault()
        setError('')
        setSubmitting(true)
        try {
            await login({ email, password })
            const from = (location.state as { from?: string } | null)?.from ?? '/'
            navigate(from, { replace: true })
        } catch (err) {
            const message = axios.isAxiosError(err)
                ? (err.response?.data?.message ?? 'Something went wrong. Please try again.')
                : 'Something went wrong. Please try again.'
            setError(message)
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="grid min-h-screen bg-white md:grid-cols-2">
            <section
                aria-label="AdminLife"
                className="flex flex-col justify-between gap-10 bg-neutral-900 px-6 py-8 text-white sm:p-12"
            >
                <span className="text-[22px] font-medium tracking-[-0.03em]">AdminLife</span>
                <p className="max-w-[520px] text-[34px] font-normal leading-[1.05] tracking-[-0.035em] sm:text-[56px]">
                    Your day, training, food and money in one calm place.
                </p>
                <span className="hidden text-[13px] text-[#bdbdbd] md:block">Private to you.</span>
            </section>
            <main className="grid place-items-center px-6 py-10 sm:p-12">
                <form onSubmit={handleSubmit} className="flex w-full max-w-[380px] flex-col gap-5">
                    <div>
                        <Eyebrow>Welcome back</Eyebrow>
                        <h1 className="mt-2.5 text-[36px] font-normal leading-[1.1] tracking-[-0.03em]">Sign in</h1>
                    </div>
                    {error && <Alert variant="danger">{error}</Alert>}
                    <Input
                        label="Email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                    />
                    <Input
                        label="Password"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                    />
                    <button
                        type="submit"
                        disabled={submitting || loading}
                        className="label-caps h-[52px] bg-neutral-900 text-[11px] text-white transition-colors hover:bg-black disabled:opacity-50"
                    >
                        {submitting ? 'Signing in…' : 'Sign in'}
                    </button>
                </form>
            </main>
        </div>
    )
}
