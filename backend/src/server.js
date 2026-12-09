import express from 'express'
import { PORT } from '../config/config';
const app = express();

async function start() {
    app.listen(PORT, () => console.log(`Server Started at Port: ${PORT}`))
}

start().catch(err => {
    console.log(`Issue Occurred while Starting Server: ${err}`)
    process.exit(1)
})






