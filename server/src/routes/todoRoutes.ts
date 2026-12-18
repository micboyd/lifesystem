import { Router } from 'express'
import {
    listTodos,
    todoSummary,
    listOverdue,
    createTodo,
    updateTodo,
    reorderTodos,
    deleteTodo,
    moveTodos,
    copyTodos,
} from '../controllers/todoController'
import { requireAuth } from '../middleware/auth'

const router = Router()
router.use(requireAuth)

router.get('/', listTodos)
router.get('/summary', todoSummary)
router.get('/overdue', listOverdue)
router.post('/', createTodo)
router.post('/move', moveTodos)
router.post('/copy', copyTodos)
router.put('/reorder', reorderTodos)
router.put('/:id', updateTodo)
router.delete('/:id', deleteTodo)

export default router
